/** Building blocks of the Android screens, drawn as in the prototype. */
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Info, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCare } from "../hooks/CareAppContext";
import { Avatar } from "../components/Avatar";
import { Modal } from "../components/Modal";
import type { HubTab } from "../components/navigation/navItems";
import type { Medicine } from "../api";
import { part, type DayPart } from "../lib/dates";
import { partOfMed } from "./facts";

export const Bar = ({
  title,
  action,
  className = "",
}: {
  title: ReactNode;
  action?: ReactNode;
  className?: string;
}) => (
  <header className={`a-bar ${className}`}>
    <button className="icon-btn" aria-label="Back" onClick={() => window.history.back()}>
      <ChevronLeft size={24} aria-hidden="true" />
    </button>
    <h1>{title}</h1>
    {action}
  </header>
);

/** Back button, title and one action, for screens opened from another screen. */
export function Page({
  title,
  action,
  foot,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="a-page">
      <Bar title={title} action={action} />
      {children}
      {foot && <div className="a-foot">{foot}</div>}
    </div>
  );
}

/** Title of a main screen, with the person it is about. */
export function Head({ title, text, person }: { title: string; text?: string; person?: boolean }) {
  return (
    <header className="a-head">
      <div>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {person && <PersonButton />}
    </header>
  );
}

function PersonButton() {
  const { patient } = useCare();
  const [open, setOpen] = useState(false);
  if (!patient?.id) return null;
  return (
    <>
      <button className="a-who" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Avatar name={patient.name} src={patient.profileImageUrl} size="sm" />
        <b>{patient.name.split(" ")[0] || "Unnamed"}</b>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && <PersonSheet onClose={() => setOpen(false)} />}
    </>
  );
}

export function PersonSheet({ onClose }: { onClose: () => void }) {
  const app = useCare();
  return (
    <Modal title="Whose medicines?" onClose={onClose}>
      <ul className="person-list">
        {app.patients
          .filter((p) => p.id)
          .map((p) => (
            <li key={p.id}>
              <button
                aria-pressed={p.id === app.patient?.id}
                onClick={() => {
                  onClose();
                  if (p.id !== app.patient?.id) void app.selectPatient(p);
                }}
              >
                <Avatar name={p.name} src={p.profileImageUrl} />
                <b>{p.name || (p.relationship === "self" ? "Me" : "Unnamed patient")}</b>
                {p.id === app.patient?.id && <Check size={20} aria-hidden="true" />}
              </button>
            </li>
          ))}
      </ul>
      {app.patient?.id && (
        <button className="btn soft full" onClick={() => app.setTab("person")}>
          About {app.patient.name.split(" ")[0] || "this person"}
        </button>
      )}
      {!app.readOnly && (
        <button className="text-btn" onClick={() => app.startAddPatient()}>
          Add another person
        </button>
      )}
    </Modal>
  );
}

export const Card = ({ children }: { children: ReactNode }) => (
  <div className="card a-card">{children}</div>
);
export type Tone = "m" | "a" | "e" | "n" | "r" | "";
export const Tile = ({ icon: Icon, tone = "" }: { icon: LucideIcon; tone?: Tone }) => (
  <span className={`a-tile ${tone && `t-${tone}`}`}>
    <Icon size={20} aria-hidden="true" />
  </span>
);

/** One line of a list. With onClick or href it is a button or a link, and shows an arrow. */
export function Row({
  lead,
  title,
  text,
  end,
  onClick,
  href,
  arrow = true,
}: {
  lead?: ReactNode;
  title: ReactNode;
  text?: ReactNode;
  end?: ReactNode;
  onClick?: () => void;
  href?: string;
  arrow?: boolean;
}) {
  const inside = (
    <>
      {lead}
      <span className="a-copy">
        <b>{title}</b>
        {text && <span>{text}</span>}
      </span>
      {end}
      {(onClick || href) && arrow && <ChevronRight className="a-go" size={18} aria-hidden="true" />}
    </>
  );
  return href ? (
    <a className="a-row" href={href}>
      {inside}
    </a>
  ) : onClick ? (
    <button className="a-row" onClick={onClick}>
      {inside}
    </button>
  ) : (
    <div className="a-row">{inside}</div>
  );
}

export function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="a-chips" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  title,
  text,
  on,
  onChange,
}: {
  title: string;
  text?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button className="a-row" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="a-copy">
        <b>{title}</b>
        {text && <span>{text}</span>}
      </span>
      <i className="a-switch" aria-hidden="true" />
    </button>
  );
}

export const Note = ({ tone = "n", children }: { tone?: Tone; children: ReactNode }) => (
  <div className={`a-note t-${tone}`}>
    {tone === "r" || tone === "m" ? (
      <TriangleAlert size={20} aria-hidden="true" />
    ) : tone === "a" ? (
      <Check size={20} aria-hidden="true" />
    ) : (
      <Info size={20} aria-hidden="true" />
    )}
    <span>{children}</span>
  </div>
);

/** Recorded allergies, always in the same place and colour. */
export const AllergyNote = ({ allergies }: { allergies: string[] }) =>
  allergies.length ? (
    <Note tone="r">
      <b>Allergies: {allergies.join(", ")}</b>
    </Note>
  ) : null;

const COLOURS: Record<DayPart, string> = {
  Morning: "#F2A93B",
  Afternoon: "#2FA37A",
  Evening: "#E8735A",
  Night: "#5B6BE0",
};

/** The medicine's picture: shape from its form, colour from its time of day. */
export function MedArt({
  form,
  time,
  size = 40,
}: {
  form: string;
  /** `HH:mm`, or the part of the day. */
  time: string;
  size?: number;
}) {
  const c = COLOURS[(time in COLOURS ? time : part(time)) as DayPart];
  const kind = (form || "pill").toLowerCase();
  return (
    <svg
      className="a-med"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      style={{ background: `color-mix(in srgb, ${c} 13%, var(--surface))` }}
      aria-hidden="true"
    >
      {kind === "injection" ? (
        <g
          transform="rotate(45 24 24)"
          fill="none"
          stroke={c}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="19" y="15" width="10" height="17" rx="2.5" />
          <path d="M24 32v7M20.5 9h7M24 9v6" />
          <path
            d="M19 24h10v5.5a2.5 2.5 0 0 1-2.5 2.5h-5a2.5 2.5 0 0 1-2.5-2.5z"
            fill={c}
            stroke="none"
          />
        </g>
      ) : kind === "drops" ? (
        <path d="M24 10.5c-5 6.5-9 11-9 16a9 9 0 0 0 18 0c0-5-4-9.5-9-16Z" fill={c} />
      ) : kind === "syrup" ? (
        <g fill={c}>
          <path d="M20 9h8v5l3 4v18a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3V18l3-4z" opacity=".32" />
          <path d="M17 24h14v12a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3z" />
        </g>
      ) : kind === "inhaler" ? (
        <g fill={c}>
          <rect x="17" y="9" width="12" height="13" rx="3" opacity=".35" />
          <path d="M15 20h16v10h7v7H20a5 5 0 0 1-5-5z" />
        </g>
      ) : kind === "powder" ? (
        <g fill={c}>
          <rect x="13" y="12" width="22" height="25" rx="3" opacity=".32" />
          <path d="M13 17h22v5H13z" />
        </g>
      ) : kind === "pill" ? (
        <g transform="rotate(-45 24 24)" fill={c}>
          <rect x="9" y="17" width="30" height="14" rx="7" opacity=".32" />
          <path d="M24 17h8a7 7 0 0 1 0 14h-8z" />
        </g>
      ) : (
        <g fill={c}>
          <circle cx="24" cy="24" r="12" opacity=".32" />
          <path d="M24 12a12 12 0 0 1 0 24z" />
        </g>
      )}
    </svg>
  );
}
export const MedicinePicture = ({ m, size }: { m: Medicine; size?: number }) => (
  <MedArt form={m.form} time={partOfMed(m)} size={size} />
);

// The medicine whose screen is open. Kept for the visit, so Back and reload return to it.
const OPEN = "tended.medicine";
export const openMedicine = (id: string) => {
  sessionStorage.setItem(OPEN, id);
  window.location.hash = "/medicine";
};
export const openMedicineId = () => sessionStorage.getItem(OPEN) || "";
export const go = (tab: HubTab) => () => {
  window.location.hash = `/${tab}`;
};
