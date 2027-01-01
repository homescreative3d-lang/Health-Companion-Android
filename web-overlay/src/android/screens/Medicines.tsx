import { useState } from "react";
import { FileScan, ListPlus, Plus, Search, Share2, SlidersHorizontal } from "lucide-react";
import { useCare } from "../../hooks/CareAppContext";
import { Modal } from "../../components/Modal";
import { SkeletonList } from "../../components/Skeleton";
import { isPausedOn } from "../../constants/options";
import { DAY_PARTS, fmtTime, part } from "../../lib/dates";
import { plural } from "../../lib/text";
import { byTime, soonDate, stockOf, timesOf } from "../facts";
import { PartIcon } from "./PartIcon";
import { Card, Head, MedArt, Row, Tile, go, openMedicine } from "../parts";

/** Every medicine, in the order of the day. */
export function Medicines() {
  const { meds, patient, planLoading, readOnly, startAddPatient } = useCare();
  const [find, setFind] = useState("");
  const [adding, setAdding] = useState(false);
  const q = find.trim().toLowerCase();
  const list = meds.filter((m) => `${m.name} ${m.condition}`.toLowerCase().includes(q));

  return (
    <div className="a-page">
      <Head title="Medicines" text={plural(meds.length, "medicine")} person />
      {!patient?.id ? (
        <button className="btn primary full" onClick={() => startAddPatient()}>
          Add a person first
        </button>
      ) : (
        <div className="a-trio">
          {!readOnly && (
            <button className="main" onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden="true" />
              Add
            </button>
          )}
          {!readOnly && meds.length > 1 && (
            <button onClick={go("edit-several")}>
              <SlidersHorizontal size={18} aria-hidden="true" />
              Edit several
            </button>
          )}
          {meds.length > 0 && (
            <button onClick={go("share")}>
              <Share2 size={18} aria-hidden="true" />
              Share
            </button>
          )}
        </div>
      )}
      {meds.length > 6 && (
        <label className="a-find">
          <Search size={20} aria-hidden="true" />
          <input
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Name, or what it is for"
            aria-label="Find a medicine"
          />
        </label>
      )}
      {planLoading ? (
        <SkeletonList rows={3} label="Loading medicines" />
      ) : patient?.id && !meds.length ? (
        <Card>
          <Row title="No medicines yet" text="Add the first one and Tended plans each day." />
        </Card>
      ) : (
        DAY_PARTS.map((p) => {
          const here = byTime(list.filter((m) => timesOf(m).some((t) => part(t) === p)));
          if (!here.length) return null;
          return (
            <section key={p}>
              <h2 className="a-h2">
                <PartIcon part={p} />
                {p}
              </h2>
              <Card>
                {here.map((m) => {
                  const times = timesOf(m).filter((t) => part(t) === p);
                  const s = stockOf(m);
                  return (
                    <Row
                      key={m.id}
                      lead={<MedArt form={m.form} time={p} />}
                      title={m.name}
                      text={
                        <>
                          {[m.strength, m.doseAmount, times.map(fmtTime).join(", ")]
                            .filter(Boolean)
                            .join(", ")}
                          {m.withFood && <i>With food</i>}
                          {isPausedOn(m) ? (
                            <em>Paused</em>
                          ) : (
                            s.low && (
                              <em>
                                {s.out
                                  ? "Out of stock"
                                  : m.runOutDate
                                    ? `Runs out ${soonDate(m.runOutDate)}`
                                    : "Running low"}
                              </em>
                            )
                          )}
                        </>
                      }
                      onClick={() => openMedicine(m.id)}
                    />
                  );
                })}
              </Card>
            </section>
          );
        })
      )}
      {q && !list.length && <p className="a-none">No medicine called “{find.trim()}”.</p>}
      {adding && <AddSheet onClose={() => setAdding(false)} />}
    </div>
  );
}

export function AddSheet({ onClose }: { onClose: () => void }) {
  const app = useCare();
  return (
    <Modal title="Add medicines" onClose={onClose}>
      <Card>
        {app.can("prescription_scan") && app.can("medical_history") && (
          <Row
            lead={<Tile icon={FileScan} />}
            title="Scan a prescription"
            text="From a photo or PDF. You check it first"
            onClick={go("records")}
          />
        )}
        <Row
          lead={<Tile icon={Plus} tone="a" />}
          title="Add one, step by step"
          text="Every detail, with checks"
          onClick={() => {
            onClose();
            app.openWizard();
          }}
        />
        <Row
          lead={<Tile icon={ListPlus} tone="m" />}
          title="Type a list"
          text="Best for 2 or more medicines"
          onClick={go("type-list")}
        />
      </Card>
    </Modal>
  );
}
