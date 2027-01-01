import { useState } from "react";
import { Plus, ShoppingCart } from "lucide-react";
import type { Medicine } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { SkeletonList } from "../../components/Skeleton";
import { addDays, today } from "../../lib/dates";
import { RefillDialog, RefillHistoryDialog } from "../../screens/modals/RefillDialogs";
import { dayMonth, stockOf } from "../facts";
import { Card, Head, MedicinePicture, Note, Row, Tile, go } from "../parts";

const DAYS = 14;

/** What to buy first, and how far the rest will last. */
export function Refills() {
  const app = useCare();
  const [refill, setRefill] = useState<Medicine | null>(null);
  const [trail, setTrail] = useState<Medicine | null>(null);
  const meds = [...app.meds].sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999));
  const buy = meds.filter((m) => stockOf(m).low);
  const rest = meds.filter((m) => !stockOf(m).low);

  return (
    <div className="a-page">
      <Head title="Refills" text={buy.length ? `${buy.length} to buy soon` : ""} person />
      {app.planLoading ? (
        <SkeletonList rows={3} label="Loading stock" />
      ) : !meds.length ? (
        <Card>
          <Row title="No stock to track yet" text="Add a medicine and how much you have." />
        </Card>
      ) : (
        <>
          <Card>
            <Row
              lead={<Tile icon={ShoppingCart} tone="m" />}
              title="Plan what to buy"
              text="One list for the days ahead"
              onClick={go("planner")}
            />
          </Card>
          {buy.length > 0 ? (
            <h2 className="a-h2">Buy soon</h2>
          ) : (
            <Note tone="a">Nothing is running low.</Note>
          )}
          {buy.map((m) => {
            const s = stockOf(m);
            return (
              <div key={m.id} className="card a-buy">
                <Row
                  lead={<MedicinePicture m={m} size={44} />}
                  title={`${m.name} ${m.strength}`}
                  text={
                    <>
                      {s.left}
                      <i>{s.lasts}</i>
                    </>
                  }
                  end={
                    <span className={`a-tag ${s.out ? "t-r" : "t-m"}`}>
                      {s.out ? "Out of stock" : "Buy soon"}
                    </span>
                  }
                  arrow={false}
                  onClick={() => setTrail(m)}
                />
                {m.daysLeft != null && <Cover days={m.daysLeft} />}
                {!app.readOnly && (
                  <button className="btn soft full" onClick={() => setRefill(m)}>
                    <Plus size={18} aria-hidden="true" />
                    Add refill
                  </button>
                )}
              </div>
            );
          })}
          {rest.length > 0 && (
            <>
              <h2 className="a-h2">{buy.length ? "Everything else" : "Your stock"}</h2>
              <Card>
                {rest.map((m) => (
                  <Row
                    key={m.id}
                    lead={<MedicinePicture m={m} />}
                    title={`${m.name} ${m.strength}`}
                    text={`${stockOf(m).left}. ${stockOf(m).lasts}`}
                    onClick={() => setTrail(m)}
                  />
                ))}
              </Card>
            </>
          )}
        </>
      )}
      {refill && (
        <RefillDialog
          medicine={refill}
          onClose={() => setRefill(null)}
          onRefill={app.refillMedicine}
        />
      )}
      {trail && <RefillHistoryDialog medicine={trail} onClose={() => setTrail(null)} />}
    </div>
  );
}

/** Two weeks as dots: filled while the stock lasts. */
function Cover({ days }: { days: number }) {
  return (
    <div>
      <div
        className="a-cover"
        role="img"
        aria-label={`The stock covers ${Math.min(days, DAYS)} of the next ${DAYS} days`}
      >
        {Array.from({ length: DAYS }, (_, i) => (
          <i key={i} className={i < days ? "on" : ""} />
        ))}
      </div>
      <div className="a-cover-ends">
        <span>Today</span>
        <span>{dayMonth(addDays(today(), DAYS - 1))}</span>
      </div>
    </div>
  );
}
