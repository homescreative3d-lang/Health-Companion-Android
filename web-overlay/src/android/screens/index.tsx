/** Which Android screen shows for each address. Anything not listed stays the web app's screen. */
import { useEffect, type ReactElement } from "react";
import type { Dose, Medicine as Med } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { MedicalTimeline } from "../../screens/hub/MedicalTimeline";
import { StockPlanner } from "../../screens/hub/StockPlanner";
import { isStaffOnly } from "../facts";
import { Bar, Page } from "../parts";
import { Calendar } from "./Calendar";
import { History } from "./History";
import { Medicine } from "./Medicine";
import { Medicines } from "./Medicines";
import { Alerts, Display, More, Person, Settings } from "./More";
import { Emergency, Report, ShareList } from "./Papers";
import { PatientDay } from "./PatientDay";
import { Readings } from "./Readings";
import { Refills } from "./Refills";
import { EditSeveral, TypeList } from "./Several";
import { Checks } from "./SyncStatus";
import { Today } from "./Today";

/** Web screens that open from More. They keep their content and get the Android bar. */
const WEB: Record<string, string> = {
  notifications: "Reminders and alarms",
  family: "Family",
  activity: "Activity log",
  profileDetails: "Your details",
  patientDetails: "Details",
  patientDetailsEdit: "Edit details",
};
export const webBar = (tab: string) =>
  WEB[tab] ? <Bar className="a-webbar" title={WEB[tab]} /> : null;

type Actions = { onDose?: (d: Dose) => void; onMedicine: (m: Med) => void };

function Records() {
  const app = useCare();
  return (
    <Page title="Health records">
      <p className="a-for">{app.patient!.name}</p>
      <MedicalTimeline
        readOnly={app.readOnly}
        patientId={app.patient!.id}
        patientName={app.patient!.name}
        legacyNotes={app.patient!.conditions.map((text) => ({ text, kind: "condition" as const }))}
      />
    </Page>
  );
}
function Planner() {
  const app = useCare();
  return (
    <Page title="Plan what to buy">
      <StockPlanner patients={app.patients.filter((p) => p.id)} patient={app.patient!} />
    </Page>
  );
}
function TodayScreen({ onDose }: { onDose?: (d: Dose) => void }) {
  const app = useCare();
  // A linked patient who may record their own doses gets the simple screen.
  return app.readOnly && app.patient?.id && app.canActOnDoses(app.patient) ? (
    <PatientDay />
  ) : (
    <Today onReschedule={onDose} />
  );
}

function ToCareHome() {
  const { setWorkspace } = useCare();
  useEffect(() => setWorkspace("enterprise"), []); // eslint-disable-line react-hooks/exhaustive-deps
  return <p className="a-none">Opening your care home…</p>;
}

/** Screens that are about one person, so they need one. */
const NEEDS_PERSON = [
  "person",
  "emergency",
  "readings",
  "records",
  "report",
  "share",
  "planner",
  "type-list",
  "edit-several",
];
/** Screens that change the plan. */
const NEEDS_EDIT = ["type-list", "edit-several"];

export function androidScreen(
  tab: string,
  { onDose, onMedicine }: Actions,
  app: ReturnType<typeof useCare>,
): ReactElement | null {
  if (isStaffOnly(app.user, app.patients)) return <ToCareHome />;
  if (
    (NEEDS_PERSON.includes(tab) && !app.patient?.id) ||
    (NEEDS_EDIT.includes(tab) && app.readOnly)
  )
    return <More />;
  switch (tab) {
    case "today":
      return <TodayScreen onDose={onDose} />;
    case "calendar":
      return <Calendar />;
    case "medicines":
      return <Medicines />;
    case "medicine":
      return <Medicine onReschedule={onMedicine} />;
    case "type-list":
      return <TypeList />;
    case "edit-several":
      return <EditSeveral />;
    case "stock":
      return <Refills />;
    case "planner":
      return <Planner />;
    case "history":
      return <History />;
    case "readings":
      return <Readings />;
    case "report":
      return <Report />;
    case "share":
      return <ShareList />;
    case "profile":
      return <More />;
    case "person":
      return <Person />;
    case "emergency":
      return <Emergency />;
    case "records":
      return <Records />;
    case "settings":
      return <Settings />;
    case "display":
      return <Display />;
    case "checks":
      return <Checks />;
    case "alerts":
      return <Alerts />;
    default:
      return null;
  }
}
