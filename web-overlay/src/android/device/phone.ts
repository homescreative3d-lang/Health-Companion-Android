/**
 * Keeps a full copy of the person's data on the phone and decides who answers each request.
 *
 * - Reading: the phone answers at once. The server is asked in the background, and the screens change
 *   if it knows something newer.
 * - Changing something: the server is asked first, so two people can't both give the same dose without
 *   noticing. If it doesn't answer quickly, the change is applied here, kept in order with the time it
 *   was made, and sent in the background.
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
import { gist } from "./same";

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
  /** Goes up each time the server knew something newer, so that screens read again. */
  news: number;
};

const KINDS = ["patients", "medicines", "doses", "refills", "records", "changes", "zones", "names"] as const;
const ON: Cloud = { enabled: true, canChange: false };
/** How long to wait for an answer that only the server can give. */
const SLOW = 9_000;
/** How long a change waits for the server before the phone takes over. */
const QUICK = 1_500;
/** In the background there is time for a server that first has to wake up. */
const PATIENT = 60_000;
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
  private news = 0;
  /** Last time each question was checked with the server, and the answer that led to a new copy. */
  private asking = new Map<string, number>();
  private known = new Map<string, string>();
  private met = new Set<string>();
  private ended = new Set<() => void>();
  private watchers = new Set<() => void>();
  private shown: PhoneState = { ready: false, online: true, waiting: 0, checks: [], cloud: ON, syncedAt: "", sending: false, news: 0 };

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
  /** Called when the server says, in the background, that this session has ended. */
  onEnded = (fn: () => void) => {
    this.ended.add(fn);
    return () => void this.ended.delete(fn);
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
      news: this.news,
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
      this.asking.clear();
      this.known.clear();
      this.met.clear();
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
  private async send<T>(path: string, init: RequestInit = {}, change?: Change, wait = PATIENT): Promise<{ body: T; conflict: boolean }> {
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
    let late = false;
    // Without a copy on the phone there is nothing to fall back to, so it waits for as long as it takes.
    const timer = this.ready ? window.setTimeout(() => ((late = true), stop.abort()), wait) : 0;
    const token = tokenStore.get();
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
      // Slow is not the same as offline.
      if (this.isOffline(e) && !(late && wait === QUICK)) this.reached(false);
      if (e instanceof ApiError && e.status === 401 && token === tokenStore.get()) this.ended.forEach((f) => f());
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
    const server = this.cloud.enabled && Date.now() >= this.retryAt;
    if (!change) {
      const mine = await this.locally<T>(method, path, body);
      if (server) this.compareSoon(path, mine);
      return mine;
    }
    // Behind a waiting change, this one waits too: they must arrive in order.
    if (server && !this.changes.length)
      try {
        // With what this phone was showing, the server can tell that somebody else was first.
        const { problem, answer } = await this.deliver(change, QUICK);
        this.version++;
        if (problem?.fields) {
          this.checks = [{ id: change.id, at: change.at, ...problem }, ...this.checks];
          this.newer();
        } else if (problem) {
          // The fresh copy says who it was. Worth a moment, but not a long one.
          await Promise.race([this.exchange().catch(() => {}), new Promise((r) => setTimeout(r, 2 * QUICK))]);
          throw new ApiError(this.tooLate(answer) || problem.text, 409, "conflict");
        } else await this.follow(method, path, body, change);
        this.pullSoon();
        return answer as T;
      } catch (e) {
        if (!this.isOffline(e)) throw e;
      }
    const mine = await this.locally<T>(method, path, body, change);
    if (server) void this.exchange().catch(() => {});
    return mine;
  };
  /** Somebody recorded this dose while this phone still showed it as open. */
  private tooLate(d?: Dose) {
    if (!d?.medName || !["taken", "skipped"].includes(d.status)) return "";
    const by = this.data.doses.find((x) => x.id === d.id)?.actionedByUserId;
    const who = d.actionedByName || (by && this.data.names[by]) || "Someone else";
    return d.status === "taken"
      ? `${who} already gave ${d.medName}. Don't give it again.`
      : `${who} already skipped ${d.medName}. Check with each other before giving it.`;
  }
  /** Makes the copy here show a change the server accepted, until the fresh copy is there. */
  private async follow(method: string, path: string, body: any, change: Change) {
    try {
      this.engine(change.at, change.newId).handle(method, path, body);
    } catch {
      // The server knew more than this copy. The fresh one settles it.
    }
  }
  /** Asks the server the same in the background, and fetches a new copy if it answers differently. */
  private compareSoon(path: string, mine: unknown) {
    if (this.changes.length || this.sending || Date.now() - (this.asking.get(path) || 0) < 5_000) return;
    this.asking.set(path, Date.now());
    const version = this.version;
    void this.send(path)
      .then(({ body }) => {
        if (version !== this.version || this.changes.length) return;
        const theirs = gist(body);
        // An answer that stays different after a new copy is a difference in wording, not news.
        if (theirs === gist(mine) || this.known.get(path) === theirs) return;
        this.known.set(path, theirs);
        void this.exchange().catch(() => {});
      })
      .catch(() => {});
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
      // Opening the app doesn't wait for the server: the last answer first, then the new one.
      if (method === "GET" && this.ready && !this.met.has(path) && !path.startsWith("/org")) {
        this.met.add(path);
        const [kept] = await read([key]);
        if (kept !== undefined) {
          void this.send<T>(path, init)
            .then(({ body }) => {
              if (path === "/doses/window") this.window = body as any;
              void write({ [key]: body }).catch(() => {});
              if (gist(body) !== gist(kept)) this.newer();
            })
            .catch(() => {});
          return kept as T;
        }
      }
      const { body } = await this.send<T>(path, init, undefined, SLOW);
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

  private newer() {
    this.news++;
    this.tell();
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
    const before = this.ready ? gist(this.data) : "";
    // Links to photos work for an hour.
    const links = this.ready && Date.now() - Date.parse(this.syncedAt) > 50 * 60_000;
    this.data = { ...noData(), patients, records: records.flat() };
    for (const k of ["medicines", "doses", "refills", "changes", "zones", "names"] as const) (this.data as any)[k] = s[k];
    this.ready = true;
    this.syncedAt = new Date().toISOString();
    await this.keep();
    if (links || (before && before !== gist(this.data))) this.newer();
    else this.tell();
  }

  private async sendFirst() {
    const c = this.changes[0];
    let problem: Omit<Check, "id" | "at"> | null = null;
    try {
      problem = (await this.deliver(c)).problem;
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
  /** Sends one change. Without an answer, it was not sent and the problem says why. */
  private async deliver(c: Change, wait = PATIENT): Promise<{ problem: Omit<Check, "id" | "at"> | null; answer?: any }> {
    let { body, path } = c;
    let fields: Check["fields"];
    if (c.method === "PUT" && c.base) {
      const now = await this.current(path, wait);
      if (!now)
        return { problem: { title: `${c.label} was removed`, text: "Someone removed it on another phone, so your edit wasn't added." } };
      const merged = compare(c.base, body, now);
      body = merged.body;
      fields = merged.clashes;
    }
    if (c.path.endsWith("/reschedule") && c.path.startsWith("/medicine-actions") && c.base) {
      const now = await this.current(`/medicines/${c.base.id}?patientId=${c.base.patientId}`, wait);
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      if (now && !same(now.times, c.base.times) && !same(now.times, body.times))
        return {
          problem: {
            title: `${c.label}: times changed twice`,
            text: "The times were changed on another phone too. Those are in use. Yours weren't added.",
            fields: [{ key: "times", mine: body.times, theirs: now.times }],
          },
          answer: now,
        };
      // The day it was meant for may have passed while the phone was offline.
      path = c.path;
    }
    const init = { method: c.method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const { conflict, body: answer } = await this.send<any>(path, init, c, wait);
    if (conflict) {
      const who = answer?.actionedByName ? `${answer.actionedByName} also` : "Someone else also";
      return {
        problem: {
          title: `Check ${answer?.medName || "this dose"}`,
          text: `${who} recorded this dose while your phone was offline. Ask each other what was given. Your record is in the change history.`,
        },
        answer,
      };
    }
    return {
      answer,
      problem: fields?.length
        ? { title: `${c.label}: changed twice`, text: "Someone changed the same details on another phone. Theirs are in use.", fields, path }
        : null,
    };
  }
  private async current(path: string, wait = PATIENT): Promise<Shown | undefined> {
    const [, kind, id, more, recordId] = path.split(/[/?]/);
    const url =
      kind === "medicines"
        ? `/medicines?${path.split("?")[1] || ""}`
        : kind === "patients"
          ? `/patients/${id}/${more}`
          : "/patient/all";
    const { body } = await this.send<Shown[]>(url, {}, undefined, wait);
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
