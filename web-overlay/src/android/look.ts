/** How screens look on this phone: light or dark, text size, clock and language. "phone" follows the phone's own setting. */
import { isAndroidApp, TendedNative } from "../native/tendedNative";

export type Look = "phone" | "light" | "dark";
const KEY = "tended.look";

export const savedLook = (): Look => {
  const v = localStorage.getItem(KEY);
  return v === "light" || v === "dark" ? v : "phone";
};

const phoneIsDark = async () =>
  isAndroidApp()
    ? (await TendedNative.getAppearance()).dark
    : window.matchMedia("(prefers-color-scheme: dark)").matches;

/** Applies the saved look to the page and to Android's status and navigation bars. */
export async function applyLook(): Promise<void> {
  const look = savedLook();
  let dark = look === "dark";
  if (look === "phone") {
    // Use what was applied last time at once, so the screen doesn't flash while the phone answers.
    if (localStorage.getItem(`${KEY}.last`) === "dark")
      document.documentElement.dataset.theme = "dark";
    dark = await phoneIsDark().catch(() => false);
    if (savedLook() !== look) return;
  }
  localStorage.setItem(`${KEY}.last`, dark ? "dark" : "light");
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  if (isAndroidApp()) await TendedNative.setAppearance({ dark }).catch(() => {});
}

export const saveLook = (look: Look) => {
  localStorage.setItem(KEY, look);
  void applyLook();
};

type Setting = "text" | "clock" | "bold" | "lang";
export const setting = (key: Setting) => localStorage.getItem(`tended.${key}`) || "";
/** Puts the settings on the page, where the styles and the clock read them. */
export function applySettings() {
  const d = document.documentElement.dataset;
  for (const key of ["text", "clock", "bold"] as const) {
    if (setting(key)) d[key] = setting(key);
    else delete d[key];
  }
}
export const saveSetting = (key: Setting, value: string) => {
  if (value) localStorage.setItem(`tended.${key}`, value);
  else localStorage.removeItem(`tended.${key}`);
  applySettings();
};
