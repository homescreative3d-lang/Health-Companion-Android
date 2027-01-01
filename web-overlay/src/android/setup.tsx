/** Starts the Android-only parts of the interface. Imported by main.tsx in the Android build. */
import { createRoot } from "react-dom/client";
import "./dark-colors.css";
import "./prototype.css";
import { AndroidUi } from "./AndroidUi";
import { applyLook, applySettings } from "./look";
import { setUpAlarms } from "./device/alarms";
import { setUpBack } from "./back";
import { phone } from "./device/phone";
import { isAndroidApp, TendedNative } from "../native/tendedNative";
import { setUpDownloads } from "./share";
import { setUpSheets } from "./sheets";

void applyLook();
applySettings();
setUpDownloads();
setUpAlarms();
// The phone may have switched between light and dark while Tended was in the background.
document.addEventListener("visibilitychange", () => !document.hidden && void applyLook());

/** Lets the styles know which screen is open. */
const markScreen = () =>
  (document.documentElement.dataset.screen =
    window.location.hash.replace(/^#\/?/, "").split("/")[0] || "today");
window.addEventListener("hashchange", markScreen);
markScreen();

setUpSheets();
setUpBack();

// An app update first waits until everything recorded here is on the server (AppSettingsActivity.java).
(window as unknown as { tendedSync: () => void }).tendedSync = () => void phone.exchange(true).catch(() => {});
let told = -1;
const tellWaiting = () => {
  const n = phone.state().waiting;
  if (n === told || !isAndroidApp()) return;
  told = n;
  void TendedNative.setWaiting({ count: n }).catch(() => {});
};
phone.watch(tellWaiting);
const host = document.createElement("div");
document.body.append(host);
createRoot(host).render(<AndroidUi />);
