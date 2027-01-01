import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, type Medicine } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { confirmAction } from "../../components/ConfirmHost";
import { Field } from "../../components/Field";
import { blank, forms, isPausedOn } from "../../constants/options";
import { DAY_PARTS, fmtTime, part, today, type DayPart } from "../../lib/dates";
import { formatQty, parseDose } from "../../lib/doseQuantity";
import { err } from "../../lib/errors";
import { allergiesIn, timesOf, useRecords } from "../facts";
import { AllergyNote, Card, Choices, MedicinePicture, Note, Page } from "../parts";

/** Saves one after another and keeps what failed, so nothing is lost or saved twice. */
async function each<T>(list: T[], save: (x: T) => Promise<unknown>) {
  const failed: { item: T; why: string }[] = [];
  for (const item of list)
    try {
      await save(item);
    } catch (e) {
      failed.push({ item, why: err(e) });
    }
  return failed;
}

const shift = (t: string, by: number) => {
  const [h, m] = t.split(":").map(Number);
  const n = h * 60 + m + by;
  return n < 0 || n > 1439
    ? null
    : `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
};

/** Move, pause or resume several medicines together, with a preview before saving. */
export function EditSeveral() {
  const app = useCare();
  const [chosen, setChosen] = useState<string[]>([]);
  const [what, setWhat] = useState<"move" | "pause" | "resume">("move");
  const [by, setBy] = useState(30);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const meds = app.meds.filter((m) => chosen.includes(m.id));
  const parts = DAY_PARTS.filter((p) =>
    app.meds.some((m) => timesOf(m).some((t) => part(t) === p)),
  );
  const flip = (ids: string[], on: boolean) =>
    setChosen((c) => (on ? [...new Set([...c, ...ids])] : c.filter((x) => !ids.includes(x))));

  const plan = (m: Medicine): { text: string; ok: boolean; times: string[] } => {
    const now = timesOf(m);
    const paused = isPausedOn(m);
    if (what === "pause")
      return paused
        ? { text: "Already paused", ok: false, times: [] }
        : { text: "Pause from today", ok: true, times: [] };
    if (what === "resume")
      return paused
        ? { text: "Resume today", ok: true, times: [] }
        : { text: "Not paused", ok: false, times: [] };
    if (paused) return { text: "Paused, so it stays as it is", ok: false, times: [] };
    if (m.scheduleValidFrom && m.scheduleValidFrom > today())
      return { text: "New times already start later", ok: false, times: [] };
    const next = now.map((t) => shift(t, by));
    if (next.some((t) => !t))
      return { text: "Would move to another day, so it stays", ok: false, times: [] };
    const times = next as string[];
    return {
      text: `${now.map(fmtTime).join(", ")} to ${times.map(fmtTime).join(", ")}`,
      ok: true,
      times,
    };
  };
  const todo = meds.filter((m) => plan(m).ok);

  const save = async () => {
    const n = `${todo.length} ${todo.length === 1 ? "medicine" : "medicines"}`;
    const ok = await confirmAction({
      title: what === "move" ? `Move ${n}?` : what === "pause" ? `Pause ${n}?` : `Resume ${n}?`,
      message:
        what === "pause"
          ? "No doses or reminders until you resume them."
          : what === "resume"
            ? "Doses and reminders start again."
            : "Reminders follow the new times from today. Doses already recorded stay as they are.",
      confirmLabel: what === "move" ? "Move" : what === "pause" ? "Pause" : "Resume",
      tone: "default",
    });
    if (!ok) return;
    setBusy(true);
    setFailed([]);
    const bad = await each(todo, (m) =>
      what === "move"
        ? api.rescheduleMedicine(m.id, today(), plan(m).times, "Changed together")
        : what === "pause"
          ? api.pauseMedicine(m.id, today(), undefined, "Paused together")
          : api.resumeMedicine(m.id),
    );
    await app.selectPatient(app.patient!); // loads the new plan
    setBusy(false);
    setChosen(bad.map((b) => b.item.id));
    setFailed(bad.map((b) => `${b.item.name}: ${b.why}`));
    if (bad.length) return;
    app.flash("Saved");
    window.history.back();
  };

  return (
    <Page
      title="Edit several"
      foot={
        <button
          className="btn primary full"
          disabled={!todo.length || busy}
          onClick={() => void save()}
        >
          {busy
            ? "Saving…"
            : todo.length
              ? `Change ${todo.length} ${todo.length === 1 ? "medicine" : "medicines"}`
              : "Choose at least one"}
        </button>
      }
    >
      <p className="a-for">{app.patient?.name}</p>
      <Choices
        label="What to change"
        options={[
          ["move", "Move times"],
          ["pause", "Pause"],
          ["resume", "Resume"],
        ]}
        value={what}
        onChange={setWhat}
      />
      {what === "move" && (
        <Choices
          label="By how much"
          options={[
            [-60, "1 hour earlier"],
            [-30, "30 min earlier"],
            [30, "30 min later"],
            [60, "1 hour later"],
          ]}
          value={by}
          onChange={setBy}
        />
      )}
      <div className="a-chips" role="group" aria-label="Choose by time of day">
        {[
          ["All", app.meds] as const,
          ...parts.map(
            (p) => [p, app.meds.filter((m) => timesOf(m).some((t) => part(t) === p))] as const,
          ),
        ].map(([label, list]) => {
          const on = list.length > 0 && list.every((m) => chosen.includes(m.id));
          return (
            <button
              key={label}
              aria-pressed={on}
              onClick={() =>
                flip(
                  list.map((m) => m.id),
                  !on,
                )
              }
            >
              {label}
            </button>
          );
        })}
      </div>
      {failed.map((f) => (
        <Note key={f} tone="r">
          {f}
        </Note>
      ))}
      <Card>
        {app.meds.map((m) => {
          const on = chosen.includes(m.id);
          return (
            <button
              key={m.id}
              className="a-row"
              role="checkbox"
              aria-checked={on}
              onClick={() => flip([m.id], !on)}
            >
              <i className="a-tick" aria-hidden="true" />
              <MedicinePicture m={m} />
              <span className="a-copy">
                <b>{m.name}</b>
                <span>{on ? plan(m).text : timesOf(m).map(fmtTime).join(", ")}</span>
              </span>
            </button>
          );
        })}
      </Card>
    </Page>
  );
}

type Line = {
  key: number;
  name: string;
  strength: string;
  form: string;
  amount: string;
  parts: DayPart[];
  stock: string;
  food: boolean;
};
const USUAL: Record<DayPart, string> = {
  Morning: "08:00",
  Afternoon: "13:00",
  Evening: "20:00",
  Night: "21:00",
};
const AMOUNT: Record<string, string> = {
  Pill: "1 tablet",
  Syrup: "5 ml",
  Drops: "1 drop",
  Inhaler: "1 puff",
  Powder: "1 sachet",
};
let key = 0;
const line = (): Line => ({
  key: ++key,
  name: "",
  strength: "",
  form: "Pill",
  amount: AMOUNT.Pill,
  parts: [],
  stock: "",
  food: false,
});

/** Several everyday medicines on one page. Anything unusual goes through "step by step". */
export function TypeList() {
  const app = useCare();
  const { records } = useRecords(app.patient?.id || "", app.can("medical_history"));
  const [lines, setLines] = useState<Line[]>(() => [line(), line()]);
  const [times, setTimes] = useState(USUAL);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: number, v: Partial<Line>) => {
    setLines((all) => all.map((l) => (l.key === k ? { ...l, ...v } : l)));
    setErrors(({ [k]: _, ...rest }) => rest);
  };
  const empty = (l: Line) => !l.name.trim() && !l.strength.trim() && !l.parts.length && !l.stock;
  const used = lines.filter((l) => !empty(l));

  const problem = (l: Line) => {
    if (!l.name.trim()) return "Add the name.";
    if (!l.strength.trim()) return "Add the strength, for example 500 mg.";
    if (!l.parts.length) return "Choose when it is taken.";
    if (!/^\s*[\d½¼¾⅓⅔]/.test(l.amount))
      return "Start the amount with a number, for example 1 tablet.";
    if (!(Number(l.stock) >= 0) || l.stock === "") return "Add how much you have now. 0 is fine.";
    const same = (n: string) => n.trim().toLowerCase() === l.name.trim().toLowerCase();
    if (app.meds.some((m) => same(m.name))) return "This medicine is already in the plan.";
    if (used.some((o) => o.key < l.key && same(o.name)))
      return "This medicine is on the list twice.";
    return "";
  };
  const save = async () => {
    const found = Object.fromEntries(used.map((l) => [l.key, problem(l)]).filter(([, p]) => p));
    setErrors(found);
    if (!used.length || Object.keys(found).length) return;
    const ok = await confirmAction({
      title: `Add ${used.length} ${used.length === 1 ? "medicine" : "medicines"} for ${app.patient!.name}?`,
      message: `${used
        .map(
          (l) =>
            `${l.name.trim()} ${l.strength.trim()}, ${l.amount.trim()}, ${l.parts.map((p) => fmtTime(times[p])).join(" and ")}`,
        )
        .join(". ")}. Compare with the strip or the prescription.`,
      confirmLabel: "Add",
      tone: "default",
    });
    if (!ok) return;
    setBusy(true);
    const bad = await each(used, (l) => {
      const { perDose, unit } = parseDose(l.amount, l.form);
      return api.createMedicine(
        {
          ...blank(),
          name: l.name.trim(),
          strength: l.strength.trim(),
          form: l.form,
          doseAmount: l.amount.trim(),
          times: l.parts.map((p) => times[p]).sort(),
          withFood: l.food,
          stockQuantity: Number(l.stock),
          stockUnit: unit,
          supplyCount: Math.floor(Number(l.stock) / perDose),
        },
        app.patient!.id,
      );
    });
    await app.selectPatient(app.patient!);
    setBusy(false);
    setLines(bad.length ? bad.map((b) => b.item) : [line()]);
    setErrors(Object.fromEntries(bad.map((b) => [b.item.key, b.why])));
    if (bad.length) return;
    app.flash("Added to the plan");
    window.location.hash = "/medicines";
  };
  const chosen = DAY_PARTS.filter((p) => lines.some((l) => l.parts.includes(p)));

  return (
    <Page
      title="Type a list"
      foot={
        <button
          className="btn primary full"
          disabled={busy || !used.length}
          onClick={() => void save()}
        >
          {busy ? "Saving…" : "Check and add"}
        </button>
      }
    >
      <p className="muted">
        For {app.patient?.name}. These are taken every day, with no end date. Use “step by step” for
        anything else.
      </p>
      <AllergyNote allergies={allergiesIn(records)} />
      {lines.map((l, i) => {
        const { unit } = parseDose(l.amount, l.form);
        return (
          <div key={l.key} className="card a-line">
            <div className="a-name-row">
              <input
                className="input"
                aria-label={`Medicine ${i + 1} name`}
                placeholder="Medicine name"
                value={l.name}
                onChange={(e) => set(l.key, { name: e.target.value })}
              />
              <input
                className="input"
                aria-label={`Medicine ${i + 1} strength`}
                placeholder="500 mg"
                value={l.strength}
                onChange={(e) => set(l.key, { strength: e.target.value })}
              />
            </div>
            <div className="a-parts" role="group" aria-label="Time of day">
              {DAY_PARTS.map((p) => (
                <button
                  key={p}
                  aria-pressed={l.parts.includes(p)}
                  onClick={() =>
                    set(l.key, {
                      parts: l.parts.includes(p) ? l.parts.filter((x) => x !== p) : [...l.parts, p],
                    })
                  }
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="a-two">
              <Field label="Kind">
                <select
                  className="input"
                  value={l.form}
                  onChange={(e) =>
                    set(l.key, { form: e.target.value, amount: AMOUNT[e.target.value] || "" })
                  }
                >
                  {forms.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </Field>
              <Field label="Each time">
                <input
                  className="input"
                  placeholder="For example, 10 units"
                  value={l.amount}
                  onChange={(e) => set(l.key, { amount: e.target.value })}
                />
              </Field>
            </div>
            <div className="a-two">
              <Field label={`How many ${formatQty(2, unit).slice(2)} do you have?`}>
                <input
                  className="input"
                  inputMode="decimal"
                  value={l.stock}
                  onChange={(e) =>
                    set(l.key, { stock: e.target.value.replace(",", ".").replace(/[^\d.]/g, "") })
                  }
                />
              </Field>
              <Field label="Food">
                <select
                  className="input"
                  value={l.food ? "1" : ""}
                  onChange={(e) => set(l.key, { food: !!e.target.value })}
                >
                  <option value="">Any time</option>
                  <option value="1">With food</option>
                </select>
              </Field>
            </div>
            {errors[l.key] && <Note tone="r">{errors[l.key]}</Note>}
            {lines.length > 1 && (
              <button
                className="text-btn a-quiet"
                onClick={() => setLines(lines.filter((x) => x.key !== l.key))}
              >
                <Trash2 size={17} aria-hidden="true" />
                Remove
              </button>
            )}
          </div>
        );
      })}
      {lines.length < 20 && (
        <button className="btn soft full" onClick={() => setLines([...lines, line()])}>
          <Plus size={18} aria-hidden="true" />
          Add medicine
        </button>
      )}
      {chosen.length > 0 && (
        <>
          <h2 className="a-h2">Times for this list</h2>
          <div className="a-two">
            {chosen.map((p) => (
              <Field key={p} label={p}>
                <input
                  className="input"
                  type="time"
                  value={times[p]}
                  onChange={(e) => e.target.value && setTimes({ ...times, [p]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        </>
      )}
    </Page>
  );
}
