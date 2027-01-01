/**
 * Android-only extras that sit beside the web app: the welcome page and the first-time tour.
 * They only read what is on screen, so the web app doesn't need to know about them.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Clock3 } from "lucide-react";
import { LogoMark } from "../components/LogoMark";
import { Row, Tile } from "./parts";

const SEEN = "tended.tour.seen";
type Step = { tab: string; find: string; title: string; text: string };

const nav = (i: number) =>
  `.mobile-tabs li:nth-child(${i}) .nav-item, .side-nav li:nth-child(${i}) .nav-item`;
const STEPS: Step[] = [
  {
    tab: "today",
    find: ".pill-box",
    title: "Today's medicines",
    text: "Each box is a part of the day. Done means everything in it was recorded.",
  },
  {
    tab: "today",
    find: ".dose-check:not(.done), .empty-card .btn",
    title: "Tap when it is taken",
    text: "Tended saves the time and who recorded it. Tap the medicine's name to skip, move or undo.",
  },
  {
    tab: "today",
    find: ".today-person",
    title: "Whose medicines are these?",
    text: "Tap the name to switch to another person. Check it before you record a dose.",
  },
  {
    tab: "today",
    find: ".today-calendar",
    title: "Other days",
    text: "The calendar shows what is planned before and after today.",
  },
  {
    tab: "today",
    find: ".today-alerts",
    title: "Alerts",
    text: "A dot on the bell means something new, like a missed dose or low stock.",
  },
  {
    tab: "medicines",
    find: nav(2),
    title: "Medicines",
    text: "The capsule opens the full list. Add a medicine or change one here.",
  },
  {
    tab: "stock",
    find: nav(3),
    title: "Refills",
    text: "The box shows what runs out soon, so you can buy it in time.",
  },
  {
    tab: "history",
    find: nav(4),
    title: "History",
    text: "The clock shows every dose, and who recorded it.",
  },
  {
    tab: "profile",
    find: nav(5),
    title: "More",
    text: "People, family, settings and help. This tour is here too.",
  },
];

/** The step's own element, for text that depends on what is there. */
const seen = (find: string) =>
  [...document.querySelectorAll<HTMLElement>(find)].find((e) => e.offsetParent !== null);

export function AndroidUi() {
  const [step, setStep] = useState<number | null>(null); // -1 is the welcome card
  const [steps, setSteps] = useState<Step[]>([]);

  const begin = useCallback(() => setStep(-1), []);
  const finish = useCallback(() => {
    localStorage.setItem(SEEN, "1");
    setStep(null);
    if (!/^#?\/?(today)?$/.test(window.location.hash)) window.location.hash = "/today";
  }, []);

  useEffect(() => {
    window.addEventListener("tended:tour", begin);
    return () => {
      window.removeEventListener("tended:tour", begin);
    };
  }, [begin]);

  // First time only: wait until Today has loaded and nothing else is asking for attention.
  useEffect(() => {
    if (localStorage.getItem(SEEN)) return;
    const t = window.setInterval(() => {
      const ready =
        seen(".today-person") &&
        seen(".pill-box, .empty-card") &&
        !document.querySelector(".modal");
      if (!ready) return;
      window.clearInterval(t);
      begin();
    }, 600);
    return () => window.clearInterval(t);
  }, [begin]);

  const go = (to: number) => {
    let list = steps;
    if (step === -1) {
      // Steps about Today only make sense if their part is there (a view-only person can't tick).
      list = STEPS.filter((s) => s.tab !== "today" || seen(s.find));
      setSteps(list);
    }
    if (to >= list.length) return finish();
    const hash = `#/${list[to].tab}`;
    if (window.location.hash !== hash && !(list[to].tab === "today" && !window.location.hash))
      window.location.hash = hash;
    setStep(to);
  };

  return (
    <>
      <Hello />
      {step === -1 && <Welcome onStart={() => go(0)} onSkip={finish} />}
      {step !== null && step >= 0 && (
        <Pointer
          key={step}
          step={steps[step]}
          at={step}
          of={steps.length}
          onBack={step ? () => go(step - 1) : undefined}
          onNext={() => go(step + 1)}
          onSkip={finish}
        />
      )}
    </>
  );
}

const MET = "tended.welcome.seen";
/** One calm page before the sign-in form, the first time the app opens. */
function Hello() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (localStorage.getItem(MET)) return;
    const t = window.setInterval(() => {
      if (seen(".dashboard, .enterprise-shell")) localStorage.setItem(MET, "1");
      else if (!seen('[role="tab"]')) return;
      else setShow(true);
      window.clearInterval(t);
    }, 150);
    return () => window.clearInterval(t);
  }, []);
  const choose = (tab: number) => {
    localStorage.setItem(MET, "1");
    document.querySelectorAll<HTMLElement>('#root [role="tab"]')[tab]?.click();
    setShow(false);
  };
  useEffect(() => {
    document.getElementById("root")!.inert = show;
  }, [show]);
  if (!show) return null;
  return (
    <div className="a-welcome" role="dialog" aria-modal="true" aria-label="Welcome to Tended">
      <div className="card a-sample" aria-hidden="true">
        <Row
          lead={<Tile icon={Check} tone="a" />}
          title="Metformin"
          text="Taken 8:05 AM, by Priya"
        />
        <Row lead={<Tile icon={Check} tone="a" />} title="Calcium" text="Taken 1:40 PM, by Arjun" />
        <Row lead={<Tile icon={Clock3} />} title="Amlodipine" text="Due at 8:00 PM" />
      </div>
      <div className="card a-start">
        <h1>Care for them, together</h1>
        <p>Everyone in the family knows what was taken, when, and by whom.</p>
        <button className="btn primary full" onClick={() => choose(1)}>
          Create account
        </button>
        <button className="btn soft full" onClick={() => choose(0)}>
          I have an account
        </button>
        <small>For managing medicines, not for medical advice.</small>
      </div>
    </div>
  );
}

/** Keeps the screen behind from being used, and moves focus into the card. */
function useTourFocus(onSkip: () => void) {
  const card = useRef<HTMLDivElement>(null);
  const skip = useRef(onSkip);
  skip.current = onSkip;
  useEffect(() => {
    const root = document.getElementById("root")!;
    root.inert = true;
    card.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && skip.current();
    document.addEventListener("keydown", onKey);
    return () => {
      root.inert = false;
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return card;
}

function Welcome({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  const card = useTourFocus(onSkip);
  return (
    <div className="tour tour-welcome" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="tour-card" ref={card} tabIndex={-1}>
        <LogoMark size={48} />
        <h2 id="tour-title">Welcome to Tended</h2>
        <p>See where everything is. It takes less than a minute.</p>
        <button className="btn primary full" onClick={onStart}>
          Show me around
        </button>
        <button className="text-btn" onClick={onSkip}>
          Skip
        </button>
      </div>
    </div>
  );
}

function Pointer({
  step,
  at,
  of,
  onBack,
  onNext,
  onSkip,
}: {
  step: Step;
  at: number;
  of: number;
  onBack?: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const card = useTourFocus(onSkip);
  const light = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLSpanElement>(null);

  // Screens load at their own pace, so the light follows its target until the step ends.
  useLayoutEffect(() => {
    let frame = 0;
    let scrolled = false;
    const place = () => {
      frame = requestAnimationFrame(place);
      const target = seen(step.find);
      const c = card.current!;
      const l = light.current!;
      const a = arrow.current!;
      if (!target) {
        l.style.cssText = "left:50%;top:-20px;width:0;height:0";
        a.hidden = true;
        c.style.top = `${window.innerHeight - c.offsetHeight - 16}px`;
        return;
      }
      if (!scrolled) {
        scrolled = true;
        if (!target.closest("nav")) target.scrollIntoView({ block: "center" });
      }
      const r = target.getBoundingClientRect();
      const pad = target.closest("nav") ? 2 : 6;
      const top = Math.max(4, r.top - pad);
      const bottom = Math.min(window.innerHeight - 4, r.bottom + pad);
      const left = Math.max(4, r.left - pad);
      const right = Math.min(window.innerWidth - 4, r.right + pad);
      l.style.cssText = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px`;
      const below = bottom + 18 + c.offsetHeight < window.innerHeight - 8;
      const y = below ? bottom + 18 : Math.max(8, top - 18 - c.offsetHeight);
      c.style.top = `${y}px`;
      a.hidden = false;
      a.style.left = `${Math.max(34, Math.min(window.innerWidth - 52, (left + right) / 2 - 9))}px`;
      a.style.top = `${below ? y - 8 : y + c.offsetHeight - 10}px`;
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [step, card]);

  const last = at === of - 1;
  return (
    <div
      className="tour"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      aria-describedby="tour-text"
    >
      <div className="tour-light" ref={light} />
      <span className="tour-arrow" ref={arrow} />
      <div className="tour-card" ref={card} tabIndex={-1}>
        <div className="tour-top">
          <span className="tour-dots" role="img" aria-label={`Step ${at + 1} of ${of}`}>
            {Array.from({ length: of }, (_, i) => (
              <i key={i} className={i === at ? "on" : ""} />
            ))}
          </span>
          {!last && (
            <button className="text-btn" onClick={onSkip}>
              Skip
            </button>
          )}
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-text">{step.text}</p>
        <div className="tour-buttons">
          {onBack && (
            <button className="btn soft" onClick={onBack}>
              Back
            </button>
          )}
          <button className="btn primary" onClick={onNext}>
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
