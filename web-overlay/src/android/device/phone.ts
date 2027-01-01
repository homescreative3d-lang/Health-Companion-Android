/**
 * Keeps a full copy of the person's data on the phone and decides who answers each request.
 *
 * - Online: the server answers, and the copy is refreshed after every change.
 * - No connection: the phone answers. Changes are applied at once, kept in order with the time they
 *   were made, and sent when the connection is back.
 * - Sync off (one person, no family): the phone always answers. The changes stay in the same list, so
 *   turning sync on later sends them all.
 *
 * Nothing the person recorded is dropped silently: what the server can't accept becomes a "check".
 */
import { ApiError, overNetwork } from "../../api/client";
import type { Dose } from "../../api";
import { tokenStore } from "../../api/tokenStore";
import { isAndroidApp, TendedNative } from "../../native/tendedNative";
import { Engine, Refused } from "./engine";
import { noData, type Data, type Shown } from "./rows";
import { forget, read, write } from "./store";
import { compare } from "./merge";
import { addDays, local } from "./plan";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Change = {
  /** Sent with the change, so the server applies it once even if it arrives twice. */
  id: string;
  at: string;
  method: string;
  path: string;
  body?: any;
  newId: string;
  /** What the person saw when they made the change. */
  base?: any;
  slot?: string;
  /** In plain words, for the list of things to check. */
  label: string;
};
export type Check = {
  id: string;
  at: string;
  title: string;
  text: string;
  /** Fields changed on two phones: what each says, and how to apply mine. */
  fields?: { key: string; mine: unknown; theirs: unknown }[];
  path?: string;
};
/** Doses for the days ahead, for alarms. */
type Plan = { today: string; doses: Dose[]; zones: Record<string, string>; patientIds: string[] };
type Cloud = { enabled: boolean; canChange: boolean; reason?: string | null };
export type PhoneState = {
  ready: boolean;
  online: boolean;
  waiting: number;
  checks: Check[];
  cloud: Cloud;
  syncedAt: string;
  sending: boolean;
};

const KINDS = ["patients", "medicines", "doses", "refills", "records", "changes", "zones", "names"] as const;
const ON: Cloud = { enabled: true, canChange: false };
const SLOW = 9_000;
const uuid = () => crypto.randomUUID();

class Phone {
  private user = "";
  private name = "";
  private data: Data = noData();
  private changes: Change[] = [];
  private checks: Check[] = [];
  private cloud: Cloud = ON;
  private syncedAt = "";
  private ready = false;
  /** No server to sync with (an older version), so the app works as the web app does. */
  private unsupported = false;
  private online = true;
  private retryAt = 0;
  private version = 0;
  private window = { earlyMinutes: 30, windowHours: 12 };
  private loading: Promise<void> | null = null;
  private sending: Promise<void> | null = null;
  private pulling = 0;
  private watchers = new Set<() => void>();
  private shown: PhoneState = { ready: false, online: true, waiting: 0, checks: [], cloud: ON, syncedAt: "", sending: false };

  constructor() {
    window.addEventListener("online", () => this.wake(0));
    document.addEventListener("visibilitychange", () => !document.hidden && this.wake(60_000));
    window.setInterval(() => this.wake(10 * 60_000), 30_000);
    // Once the page has started, whatever it shows first.
    window.setTimeout(() => this.wake(0), 500);
  }
  /** Sends what is waiting, and refreshes a copy older than this. */
  private wake(age: number) {
    const old = Date.now() - Date.parse(this.syncedAt || "2000-01-01") > age;
    if (!tokenStore.get() || (this.online && !this.changes.length && !old)) return;
    this.retryAt = 0;
    void this.exchange().catch(() => {});
  }

  // ---------- what the screens can see ----------
  state = () => this.shown;
  watch = (fn: () => void) => {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  };
  private tell() {
    this.shown = {
      ready: this.ready,
      online: this.online,
      waiting: this.changes.length,
      checks: this.checks,
      cloud: this.cloud,
      syncedAt: this.syncedAt,
      sending: !!this.sending,
    };
    this.watchers.forEach((w) => w());
  }

  // ---------- loading and keeping ----------
  private key = (k: string) => `${this.user}:${k}`;
  private claims(): { sub?: string; iat?: number } {
    try {
      return JSON.parse(atob(tokenStore.get()!.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    } catch {
      return {};
    }
  }
  private who = () => this.claims().sub || "";
  private async load(): Promise<void> {
    const user = this.who();
    if (user === this.user && !this.loading) return;
    if (user !== this.user) {
      this.user = user;
      this.ready = this.unsupported = false;
      this.data = noData();
      this.changes = [];
      this.checks = [];
      this.cloud = ON;
      this.syncedAt = "";
      this.loading = !user
        ? null
        : read([...KINDS, "waiting", "checks", "about"].map(this.key)).then((v) => {
            if (this.user !== user) return;
            const about = v[KINDS.length + 2] as any;
            this.changes = (v[KINDS.length] as Change[]) || [];
            this.checks = (v[KINDS.length + 1] as Check[]) || [];
            if (about) {
              KINDS.forEach((k, i) => v[i] && ((this.data as any)[k] = v[i]));
              Object.assign(this, { cloud: about.cloud, syncedAt: about.syncedAt, name: about.name, window: about.window });
              this.ready = true;
            }
          });
    }
    await this.loading;
    this.loading = null;
    this.tell();
  }
  private about = () => ({ cloud: this.cloud, syncedAt: this.syncedAt, name: this.name, window: this.window });
  /** Saves the copy and the waiting changes together, so neither can exist without the other. */
  private keep() {
    return write({
      ...Object.fromEntries(KINDS.map((k) => [this.key(k), this.data[k]])),
      [this.key("waiting")]: this.changes,
      [this.key("checks")]: this.checks,
      [this.key("about")]: this.about(),
    });
  }

  // ---------- talking to the server ----------
  private async send<T>(path: string, init: RequestInit = {}, change?: Change): Promise<{ body: T; conflict: boolean }> {
    let conflict = false;
    const headers: Record<string, string> = change
      ? {
          "X-Tended-Op": change.id,
          "X-Tended-At": change.at,
          "X-Tended-Id": change.newId,
          ...(typeof change.base === "string" ? { "X-Tended-Base": change.base } : {}),
          ...(change.slot ? { "X-Tended-Slot": change.slot } : {}),
        }
      : {};
    const stop = new AbortController();
    // Waiting for a sleeping server is only worth it when the phone can't answer instead.
    const timer = this.ready ? window.setTimeout(() => stop.abort(), SLOW) : 0;
    try {
      const body = await overNetwork<T>(path, {
        ...init,
        headers,
        signal: stop.signal,
        seen: (r: Response) => (conflict = r.headers.get("X-Tended-Conflict") === "1"),
      } as RequestInit);
      this.reached(true);
      return { body, conflict };
    } catch (e) {
      if (this.isOffline(e)) this.reached(false);
      throw e;
    } finally {
      window.clearTimeout(timer);
    }
  }
  /** No answer, or an answer that says nothing about the change itself. */
  private isOffline = (e: unknown) =>
    !(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.status === 429 || e.status === 408;
  private reached(ok: boolean) {
    if (!ok) this.retryAt = Date.now() + 15_000;
    if (ok !== this.online) {
      this.online = ok;
      this.tell();
    }
  }

  // ---------- answering the app ----------
  request = async <T>(path: string, init: RequestInit = {}, auth = true): Promise<T> => {
    if (!auth || !tokenStore.get()) return overNetwork<T>(path, init, auth);
    await this.load();
    const method = (init.method || "GET").toUpperCase();
    if (!Engine.covers(path)) return this.other<T>(path, init, method);
    if (!this.ready || this.unsupported) {
      const r = (await this.send<T>(path, init)).body;
      if (method !== "GET") {
        this.ahead = null;
        if (this.unsupported) this.tell();
      }
      if (!this.unsupported) void this.exchange().catch(() => {});
      return r;
    }
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const change = method === "GET" ? undefined : this.describe(method, path, body);
    if (this.cloud.enabled && Date.now() >= this.retryAt) {
      if (this.changes.length) await this.exchange().catch(() => {});
      if (!this.changes.length && Date.now() >= this.retryAt)
        try {
          // The server judges a change made right now by what it has itself.
          const r = await this.send<T>(path, init, change && { ...change, base: undefined });
          if (change) this.version++;
          if (change || this.isNews(path, r.body)) this.pullSoon();
          return r.body;
        } catch (e) {
          if (!this.isOffline(e)) throw e;
        }
    }
    return this.locally<T>(method, path, body, change);
  };
  /** The server's answer differs from the copy here, for example after a change on another phone. */
  private isNews(path: string, body: unknown): boolean {
    if (!Array.isArray(body)) return false;
    if (path.startsWith("/medicines?"))
      return body.some((m) => {
        const mine = this.data.medicines.find((x) => x.id === m.id);
        return !mine || mine.stockQuantity !== m.stockQuantity || mine.timesJson !== JSON.stringify(m.times);
      });
    if (path.startsWith("/doses?"))
      return body.some((d) => {
        const mine = this.data.doses.find((x) => x.id === d.id);
        const done = (s?: string) => (s && ["taken", "skipped", "rescheduled"].includes(s) ? s : "");
        return !d.isVirtual && (done(mine?.status) !== done(d.status) || !this.data.medicines.some((m) => m.id === d.medicineId));
      });
    return path === "/patient/all" && body.length !== this.data.patients.length;
  }
  private engine(at: string, newId: string) {
    this.data.names[this.user] = this.name;
    return new Engine(this.data, { at: new Date(at), me: { id: this.user, name: this.name }, newId, ...this.window });
  }
  private async locally<T>(method: string, path: string, body: any, change?: Change): Promise<T> {
    const before = change ? structuredClone(this.data) : null;
    try {
      const r = this.engine(change?.at ?? new Date().toISOString(), change?.newId ?? "").handle(method, path, body);
      if (change) {
        this.changes.push(change);
        this.version++;
        await this.keep();
        this.tell();
      }
      return structuredClone(r) as T;
    } catch (e) {
      if (before) this.data = before;
      if (change) this.changes = this.changes.filter((c) => c !== change);
      throw e instanceof Refused ? new ApiError(e.message, e.status, e.status === 404 ? "not_found" : "validation_error") : e;
    }
  }
  /** Everything needed to send this change later and to notice that someone else changed the same thing. */
  private describe(method: string, path: string, body: any): Change {
    const id = path.split("/")[2]?.split("?")[0];
    const change: Change = { id: uuid(), at: new Date().toISOString(), method, path, body, newId: uuid(), label: "" };
    const medicine = this.data.medicines.find((m) => m.id === id);
    if (path.startsWith("/doses/")) {
      const d = this.data.doses.find((x) => x.id === id);
      const m = this.data.medicines.find((x) => x.id === (d?.medicineId ?? body?.medicineId));
      if (d) {
        change.base = ["taken", "skipped", "rescheduled"].includes(d.status) ? d.status : "open";
        if (!d.rescheduledFromId) change.slot = `${d.medicineId}|${d.date}|${d.time}`;
      }
      const what = path.endsWith("/taken") ? "Taken" : path.endsWith("/skip") ? "Skipped" : path.endsWith("/undo") ? "Undone" : "Moved";
      change.label = `${what}: ${m?.name || "a medicine"}${d ? `, ${d.date} ${d.time}` : ""}`;
    } else if (medicine) {
      change.label = medicine.name;
      change.base = this.engine(change.at, "").handle("GET", `/medicines?patientId=${medicine.patientId}`);
      change.base = (change.base as Shown[]).find((x) => x.id === id);
    } else {
      change.label = body?.name || body?.title || "A change";
      const old = path.startsWith("/patient/")
        ? this.data.patients.find((p) => p.id === id)
        : this.data.records.find((r) => path.endsWith(r.id));
      if (method === "PUT" && old) change.base = structuredClone(old);
    }
    return change;
  }
  /** Requests only the server can answer. The last answer is shown while there is no connection. */
  private async other<T>(path: string, init: RequestInit, method: string): Promise<T> {
    const key = this.key(`seen:${path}`);
    try {
      if (method === "GET" && this.ready && Date.now() < this.retryAt) throw new ApiError("", 0, "network");
      const { body } = await this.send<T>(path, init);
      if (method === "GET" && this.user) void write({ [key]: body }).catch(() => {});
      if (path === "/auth/me") this.name = (body as any).displayName;
      if (path === "/doses/window") this.window = body as any;
      // Starting or joining a family turns sync on at the server.
      if (method !== "GET" && path.startsWith("/family")) void this.exchange(true).catch(() => {});
      return body;
    } catch (e) {
      if (method !== "GET" || !this.isOffline(e)) throw e;
      const [kept] = await read([key]);
      if (kept === undefined) throw e;
      return kept as T;
    }
  }

  // ---------- sending and fetching ----------
  private pullSoon() {
    window.clearTimeout(this.pulling);
    this.pulling = window.setTimeout(() => void this.exchange().catch(() => {}), 1500);
  }
  /** Sends what is waiting, then fetches a fresh copy. One at a time. */
  exchange = (force = false): Promise<void> => {
    if (!force && Date.now() < this.retryAt) return Promise.resolve();
    return (this.sending ??= this.both().finally(() => {
      this.sending = null;
      this.tell();
    }));
  };
  private async both() {
    await this.load();
    if (!this.user) return;
    await this.fromAlarms();
    const had = this.cloud.enabled;
    try {
      this.cloud = (await this.send<Cloud>("/sync")).body;
    } catch (e) {
      // A server from before sync: nothing to do but work as before.
      if (e instanceof ApiError && e.status === 404) this.unsupported = !this.ready;
      throw e;
    }
    this.unsupported = false;
    await this.renew().catch(() => {});
    if (had !== this.cloud.enabled) this.tell();
    // The very first copy is needed even with sync off: it is what the phone starts from.
    if (!this.cloud.enabled && this.ready) return this.keep();
    while (this.changes.length) await this.sendFirst();
    await this.pull();
  }
  private async pull() {
    const version = this.version;
    const user = this.user;
    const [{ body: s }, { body: patients }] = await Promise.all([
      this.send<any>("/sync/snapshot"),
      this.send<Shown[]>("/patient/all"),
    ]);
    const records = await Promise.all(
      patients
        .filter((p) => p.name)
        .map((p) =>
          this.send<Shown[]>(`/patients/${p.id}/medical-records`)
            .then((r) => r.body.map((x) => ({ ...x, patientId: p.id })))
            .catch((e) => {
              if (e instanceof ApiError && e.status === 403) return [];
              throw e;
            }),
        ),
    );
    // Something changed here while the copy was on its way: it is already old.
    if (version !== this.version || user !== this.user || this.changes.length) return;
    if (!this.name) this.name = s.names[this.user] || "";
    this.data = { ...noData(), patients, records: records.flat() };
    for (const k of ["medicines", "doses", "refills", "changes", "zones", "names"] as const) (this.data as any)[k] = s[k];
    this.ready = true;
    this.syncedAt = new Date().toISOString();
    await this.keep();
    this.tell();
  }

  private async sendFirst() {
    const c = this.changes[0];
    let problem: Omit<Check, "id" | "at"> | null = null;
    try {
      problem = await this.deliver(c);
    } catch (e) {
      // Signed out or no answer: keep it and try again later.
      if (this.isOffline(e) || (e instanceof ApiError && e.status === 401)) throw e;
      problem = this.explain(c, e as ApiError);
    }
    this.changes = this.changes.filter((x) => x !== c);
    if (problem) this.checks = [{ id: c.id, at: c.at, ...problem }, ...this.checks];
    await this.keep();
    this.tell();
  }
  private async deliver(c: Change): Promise<Omit<Check, "id" | "at"> | null> {
    let { body, path } = c;
    let fields: Check["fields"];
    if (c.method === "PUT" && c.base) {
      const now = await this.current(path);
      if (!now)
        return { title: `${c.label} was removed`, text: "Someone removed it on another phone, so your edit wasn't added." };
      const merged = compare(c.base, body, now);
      body = merged.body;
      fields = merged.clashes;
    }
    if (c.path.endsWith("/reschedule") && c.path.startsWith("/medicine-actions") && c.base) {
      const now = await this.current(`/medicines/${c.base.id}?patientId=${c.base.patientId}`);
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      if (now && !same(now.times, c.base.times) && !same(now.times, body.times))
        return {
          title: `${c.label}: times changed twice`,
          text: "The times were changed on another phone too. Those are in use. Yours weren't added.",
          fields: [{ key: "times", mine: body.times, theirs: now.times }],
        };
      // The day it was meant for may have passed while the phone was offline.
      path = c.path;
    }
    const init = { method: c.method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const { conflict, body: answer } = await this.send<any>(path, init, c);
    if (conflict) {
      const who = answer?.actionedByName ? `${answer.actionedByName} also` : "Someone else also";
      return {
        title: `Check ${answer?.medName || "this dose"}`,
        text: `${who} recorded this dose while your phone was offline. Ask each other what was given. Your record is in the change history.`,
      };
    }
    return fields?.length
      ? { title: `${c.label}: changed twice`, text: "Someone changed the same details on another phone. Theirs are in use.", fields, path }
      : null;
  }
  private async current(path: string): Promise<Shown | undefined> {
    const [, kind, id, more, recordId] = path.split(/[/?]/);
    const url =
      kind === "medicines"
        ? `/medicines?${path.split("?")[1] || ""}`
        : kind === "patients"
          ? `/patients/${id}/${more}`
          : "/patient/all";
    const { body } = await this.send<Shown[]>(url);
    return body.find((x) => x.id === (kind === "patients" ? recordId : id));
  }
  /** Turns a refusal into something the person can act on, or nothing when there is nothing to do. */
  private explain(c: Change, e: ApiError): Omit<Check, "id" | "at"> | null {
    if (e.status === 404 && c.method === "DELETE") return null;
    if (c.path.endsWith("/resume") && e.status === 400) return null;
    return {
      title: `Not added: ${c.label}`,
      text:
        e.status === 404
          ? "The medicine or person was removed on another phone."
          : `${e.message || "The server didn't accept it."} It was made while your phone was offline.`,
    };
  }

  // ---------- choices on the screens ----------
  /** Uses this phone's value for fields that were changed twice. */
  useMine = async (check: Check) => {
    const now = await this.current(check.path!);
    if (now) {
      const body = { ...now, ...Object.fromEntries(check.fields!.map((f) => [f.key, f.mine])) };
      await this.request(check.path!, { method: "PUT", body: JSON.stringify(body) });
    }
    await this.close(check);
  };
  close = async (check: Check) => {
    this.checks = this.checks.filter((c) => c.id !== check.id);
    await this.keep();
    this.tell();
  };
  setCloud = async (enabled: boolean) => {
    // Everything must be here before the phone is on its own, and a fresh copy is the safest start.
    if (!enabled) await this.exchange(true);
    const { body } = await this.send<Cloud>("/sync", { method: "PUT", body: JSON.stringify({ enabled }) });
    this.cloud = body;
    await this.keep();
    this.tell();
    if (enabled) await this.exchange(true);
  };
  /** Removes the copy when signing out, unless it holds something that exists nowhere else. */
  leave = async () => {
    if (!this.user || this.changes.length || !this.cloud.enabled) return;
    await forget(`${this.user}:`);
    this.user = "";
    this.ready = false;
  };

  // ---------- alarms ----------
  /** Doses marked as taken on a ringing alarm while there was no connection. */
  private async fromAlarms() {
    if (!isAndroidApp() || !this.ready) return;
    const { doses } = await TendedNative.takeAlarmRecords().catch(() => ({ doses: [] }));
    for (const { doseId, at } of doses || []) {
      const path = `/doses/${doseId}/taken`;
      const change = { ...this.describe("POST", path, undefined), at };
      await this.locally("POST", path, undefined, change).catch((e) => {
        this.checks = [{ id: change.id, at, title: `Not added: ${change.label}`, text: (e as Error).message }, ...this.checks];
      });
    }
    if (doses?.length) await this.keep();
  }
  /** Every dose from today on, for alarms. Nothing until the first copy has arrived. */
  planned = async (days: number): Promise<Plan | null> => {
    await this.load();
    if (!this.ready) return null;
    const engine = this.engine(new Date().toISOString(), "");
    return {
      today: local(new Date(), Object.values(this.data.zones)[0] || "").date,
      doses: structuredClone(engine.upcoming(days)) as Dose[],
      zones: { ...this.data.zones },
      patientIds: this.data.patients.filter((p) => p.name).map((p) => p.id),
    };
  };
  private ahead: { at: number; who: string; plan: Plan } | null = null;
  /** The same from a server that has no sync yet, which can only be asked day by day. Kept for an hour. */
  asked = async (days: number): Promise<Plan | null> => {
    if (!this.unsupported) return null;
    if (this.ahead && this.ahead.who === this.user && Date.now() - this.ahead.at < 3_600_000) return this.ahead.plan;
    const { date } = local(new Date(), "");
    const people = (await this.send<{ id: string; name: string }[]>("/patient/all")).body.filter((p) => p.name);
    const doses: Dose[] = [];
    for (let i = 0; i < days; i++) {
      const day = addDays(date, i);
      const lists = await Promise.all(people.map((p) => this.send<Dose[]>(`/doses?date=${day}&patientId=${p.id}`)));
      lists.forEach((l, n) => doses.push(...l.body.map((d) => ({ ...d, date: d.date || day, patientId: people[n].id, patientName: people[n].name }))));
    }
    const plan = { today: date, doses, zones: {}, patientIds: people.map((p) => p.id) };
    this.ahead = { at: Date.now(), who: this.user, plan };
    return plan;
  };
  /** A phone in use stays signed in, so alarms keep following the family's changes. */
  private async renew() {
    const issued = this.claims().iat || 0;
    if (Date.now() / 1000 - issued < 86_400) return;
    const { body } = await this.send<{ token: string }>("/auth/renew", { method: "POST" });
    if (this.who() === this.user) tokenStore.set(body.token);
  }
  /** The server's copy can't be used for alarms while this phone knows more. */
  ownAlarms = () => this.ready && (!this.cloud.enabled || this.changes.length > 0);
}

export const phone = new Phone();
