#!/usr/bin/env python3
"""Fits the Android screens (web-overlay/src/android) into a checkout of the web frontend.

  apply_android_ui.py FRONTEND_DIR      run by build-android.sh, before the overlay is copied

1. Small edits connect the Android screens to the web app: main.tsx loads them, the hub shows them, the top
   bar goes and the bottom bar gets its five buttons. The web repository itself is never changed.
2. Fixed colours in the web styles become variables, so dark screens work without a second stylesheet.
   Light screens keep exactly the same colours.
"""
import colorsys
import re
import sys
from pathlib import Path

# The public landing page isn't part of the app, and tokens.css holds the variables themselves.
SKIP_STYLES = {"landing.css", "tokens.css", "index.css"}
# Solid fills carry white text, so they stay deep in the dark. The same names used for text get lighter.
FILLS = {"primary": "#0b7a6e", "primary-strong": "#075e55", "danger": "#b4403a", "success": "#2f7a4f", "warning": "#8a5a0b",
         "info": "#2b5f9e", "ink": "#0f2a33", "morning": "#c98316", "afternoon": "#23885f", "evening": "#c85a40", "night": "#4c5bd4"}


TABS = ["medicine", "type-list", "edit-several", "planner", "readings", "report", "share", "person", "emergency", "records", "settings", "display", "alerts", "checks"]


def patch(path, pairs):
    """Swaps exact pieces of a web file. If one is missing, the build stops and the last release stays in use."""
    s = path.read_text(encoding="utf-8")
    for a, b in pairs:
        if s.count(a) != 1:
            raise SystemExit(f"{path} changed in the web app. Update scripts/apply_android_ui.py, which looks for:\n{a}")
        s = s.replace(a, b)
    path.write_text(s, encoding="utf-8")


def patch_code(front):
    src = front / "src"
    patch(src / "main.tsx", [('import "./styles/index.css";\n', 'import "./styles/index.css";\nimport "./android/setup";\n')])
    # Every request goes through the phone's own copy, which answers when there is no connection.
    patch(src / "api/client.ts", [
        ('import { tokenStore } from "./tokenStore";\n', 'import { tokenStore } from "./tokenStore";\nimport { phone } from "../android/device/phone";\n'),
        ("export async function request<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {\n",
         "export const request = <T>(path: string, init: RequestInit = {}, auth = true): Promise<T> =>\n  phone.request<T>(path, init, auth);\n"
         "export async function overNetwork<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {\n"),
        ("    throw new ApiError(friendlyError(\"network\", \"\"), 0, \"network\");\n  }\n",
         "    throw new ApiError(friendlyError(\"network\", \"\"), 0, \"network\");\n  }\n  (init as { seen?: (r: Response) => void }).seen?.(response);\n"),
    ])
    # The app asks for a session that lasts, and only signing out silences the alarms.
    patch(src / "api/client.ts", [
        ('  headers.set("Content-Type", "application/json");\n', '  headers.set("Content-Type", "application/json");\n  headers.set("X-Tended-App", "android");\n'),
    ])
    patch(src / "hooks/useCareApp.ts", [
        ("  const signOut = () => {\n", "  const signOut = () => {\n    tokenStore.forget();\n"),
        ('import { useHashRoute } from "./useHashRoute";\n', 'import { useHashRoute } from "./useHashRoute";\nimport { useNews } from "../android/facts";\nimport { phone } from "../android/device/phone";\n'),
        # Reading is free here, and each time the server is asked in the background what changed.
        ("const DOSE_REFRESH_MS = 60_000;", "const DOSE_REFRESH_MS = 20_000;"),
        # The screens show the copy on the phone first. When the server knew something newer, they read again.
        ("  // Today's dose count for the sidebar,", """  const news = useNews();
  const shownNews = useRef(news);
  useEffect(() => phone.onEnded(signedOut), [signedOut]);
  useEffect(() => {
    if (!user || news === shownNews.current) return;
    shownNews.current = news;
    let current = true;
    const id = patient?.id;
    void Promise.all([
      api.me(),
      api.getFamily(),
      api.getPatients(),
      id ? api.getMedicines(id) : [],
      id ? api.getDoses(selectedDate, id) : [],
    ])
      .then(([u, f, ps, m, d]) => {
        if (!current) return;
        const visible = u.isLinkedPatient ? ps.filter((p) => p.isMyPatientProfile || p.name) : ps;
        const same = visible.find((p) => p.id === id);
        // Someone this account may no longer see must not stay on the screen.
        if (id && !same) return window.location.reload();
        setUser(u);
        setFamily(f);
        setPatients(visible);
        if (same) setPatient(same);
        setMeds(m);
        setDoses(d);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [news, user?.id, patient?.id, selectedDate]);

  // Today's dose count for the sidebar,"""),
    ])
    # The phone rings by itself, also while the app is open. A second alarm in the page would keep ringing.
    patch(src / "hooks/useAlarms.ts", [
        ('import { useCallback, useEffect, useRef, useState } from "react";\n', 'import { useCallback, useEffect, useRef, useState } from "react";\nimport { Capacitor } from "@capacitor/core";\n'),
        ('  const ringing = timing && timing.alertMode !== "notification";\n', '  const ringing = !Capacitor.isNativePlatform() && timing && timing.alertMode !== "notification";\n'),
    ])
    # No bar across the top. Alerts are on Today, and the account is under More.
    patch(src / "App.tsx", [('{!(Capacitor.isNativePlatform() && app.screen === "login") && <TopBar />}', "{!Capacitor.isNativePlatform() && <TopBar />}")])
    # Email only, to log in and to sign up. A mobile number typed at log in still works, because care homes
    # can add people who have no email. Problems show in the form, next to the button.
    patch(src / "screens/auth/LoginScreen.tsx", [
        ('import { PhoneInput, phoneValid } from "../../components/PhoneInput";\n', ""),
        ('    [phone, setPhone] = useState(""),\n', ""),
        ('    if (mode === "signup" && !phoneValid(phone))\n      return onError("Enter your mobile number with a valid country code, or leave it empty.");\n', ""),
        ('              phone: phone || undefined,\n', ""),
        ('          {mode === "signup" && (\n            <PhoneInput value={phone} onChange={setPhone} label="Mobile number" />\n          )}\n', ""),
        ('          ? "Enter your email or mobile number."\n', '          ? "Enter your email."\n'),
        ('<Field label={mode === "signin" ? "Email or mobile number" : "Email"}>', '<Field label="Email">'),
        ('placeholder={mode === "signin" ? "you@email.com or 98450 12345" : "you@email.com"}\n', 'placeholder="you@email.com"\n                inputMode="email"\n                autoCapitalize="none"\n'),
        ('      onError(e instanceof Error ? e.message : "Unable to complete sign in.");\n', '      setLocalError(e instanceof Error ? e.message.replace("email, mobile number or", "email or") : "Unable to complete sign in.");\n'),
    ])
    # Bottom bar: Today, Medicines, Refills, History, More. Every other screen lights up the one it belongs to.
    home = {"medicine": "medicines", "type-list": "medicines", "edit-several": "medicines", "share": "medicines", "planner": "stock",
            "readings": "history", "report": "history", "calendar": "today", "alerts": "today", "checks": "today"}
    patch(src / "components/navigation/navItems.ts", [
        ('  "activity",\n] as const;', '  "activity",\n' + "".join(f'  "{t}",\n' for t in TABS) + "] as const;"),
        ('  { id: "calendar", label: "Calendar", icon: CalendarDays, mobile: true },\n', ""),
        ('  { id: "stock", label: "Stock planner", icon: PackageSearch },\n', '  { id: "stock", label: "Refills", icon: Package, mobile: true },\n'),
        ('icon: Clock3, mobile: true },\n', 'icon: History, mobile: true },\n'),
        ('  { id: "profile", label: "Profile", icon: User, mobile: true },\n', '  { id: "profile", label: "More", icon: Ellipsis, mobile: true },\n'),
        ('  profileDetails: "profile",\n', "".join(f'  "{t}": "{home.get(t, "profile")}",\n' for t in ["calendar", *TABS]) + '  profileDetails: "profile",\n'),
        ('import { Activity, CalendarDays, Clock3, Home, PackageSearch, Pill, User } from', 'import { Activity, Ellipsis, History, Home, Package } from'),
        ('label: "Medicines", icon: Pill,', 'label: "Medicines", icon: CapsuleIcon,'),
        ('import type { LucideIcon } from "lucide-react";\n', 'import type { LucideIcon } from "lucide-react";\nimport { CapsuleIcon } from "../../android/CapsuleIcon";\n'),
    ])
    patch(src / "components/navigation/AppNav.tsx", [
        ('base === "stock"\n        ? "medicines"\n        : base === "activity"\n          ? "profile"\n          : base\n', 'base === "activity"\n        ? "profile"\n        : base\n'),
    ])
    # The Android screens come first. The web app's own screen shows for any address they don't cover.
    hub = src / "screens/hub/Hub.tsx"
    patch(hub, [
        ('import { Today } from "./Today";\n', 'import { Today } from "./Today";\nimport { androidScreen, webBar } from "../../android/screens";\n'),
        ("  const { tab, setTab, user, patient, patients, meds } = app;\n", "  const { tab: route, setTab, user, patient, patients, meds } = app;\n"),
        ("  if (!user || !patient) return null;\n", "  if (!user || !patient) return null;\n  const screen = androidScreen(\n    route,\n    { onDose: reschedule, onMedicine: (m) => setResched({ dose: null, medicine: m }) },\n    app,\n  );\n"
         "  const tab = screen ? undefined : route;\n"),
        ('            tab={tab}\n            onNavigate={setTab}\n            variant="side"', '            tab={route}\n            onNavigate={setTab}\n            variant="side"'),
        ('<AppNav tab={tab} onNavigate={setTab} variant="bottom" />', '<AppNav tab={route} onNavigate={setTab} variant="bottom" />'),
        ("{PATIENT_SCOPED.includes(tab) &&", '{PATIENT_SCOPED.includes(tab || "") &&'),
        ("<ErrorBoundary key={`eb:${tab}:${patient.id}`}>", "<ErrorBoundary key={`eb:${route}:${patient.id}`}>"),
        ('            <div className="view" key={`${tab}:${patient.id}`}>\n', '            <div className="view" key={`${route}:${patient.id}`}>\n              {screen ?? webBar(route)}\n'),
    ])
    # Care homes get the medicine round, and their alerts (the top bar is gone here too).
    patch(src / "screens/enterprise/EnterpriseApp.tsx", [
        ('import { OrgPatients } from "./OrgPatients";\n', 'import { OrgPatients } from "./OrgPatients";\nimport { isStaffOnly } from "../../android/facts";\nimport { Rounds } from "../../android/screens/Rounds";\n'),
        ("  Activity,\n  ArrowLeftRight,\n", "  Activity,\n  ArrowLeftRight,\n  Bell,\n  ClipboardCheck,\n"),
        ('export type OrgSection = "dashboard" |', 'export type OrgSection = "dashboard" | "rounds" |'),
        ('    {\n      id: "patients",\n      label:', '    { id: "rounds", label: "Rounds", icon: ClipboardCheck, show: true },\n    {\n      id: "patients",\n      label:'),
        ('        <div className="enterprise-side-foot">\n', '        <div className="enterprise-side-foot">\n          <button type="button" className="nav-item" aria-label="Alerts" onClick={() => app.setNotificationOpen(true)}>\n'
         '            <Bell size={18} aria-hidden="true" />\n            <span>Alerts</span>\n          </button>\n'),
        # Staff accounts work in the care home only.
        ('          <button\n            type="button"\n            className="nav-item"\n            aria-label="Switch to individual account"\n',
         '          {!isStaffOnly(app.user, app.patients) && (<button\n            type="button"\n            className="nav-item"\n            aria-label="Switch to individual account"\n'),
        ("            <span>Individual account</span>\n          </button>\n", "            <span>Individual account</span>\n          </button>)}\n"),
        ('        {section === "patients" && !patientId &&', '        {section === "rounds" && <Rounds org={org} onOpen={openPatient} />}\n        {section === "patients" && !patientId &&'),
    ])
    # The clock setting reaches every screen.
    patch(src / "lib/dates.ts", [
        ("  const [h, m] = t.split(\":\").map(Number);\n  return `${h % 12", "  const [h, m] = t.split(\":\").map(Number);\n  if (document.documentElement.dataset.clock === \"24\")\n    return `${String(h).padStart(2, \"0\")}:${String(m).padStart(2, \"0\")}`;\n  return `${h % 12"),
    ])


def rgb(h):
    h = h[1:]
    h = "".join(c * 2 for c in h) if len(h) in (3, 4) else h
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], h[6:8]


def dark_twin(h, paint):
    """The colour's partner in the dark: pale paint turns deep, dark text turns pale. None if it can stay."""
    (r, g, b), alpha = rgb(h)
    hue, light, sat = colorsys.rgb_to_hls(r, g, b)
    if paint and light > 0.8:
        light, sat = 0.16 + (1 - light) * 0.4, min(sat, 0.4)
    elif not paint and light < 0.45:
        light, sat = 0.84 - light * 0.2, min(sat, 0.75)
    else:
        return None
    return "#" + "".join(f"{round(c * 255):02x}" for c in colorsys.hls_to_rgb(hue, light, sat)) + alpha


def dark_styles(front):
    light, dark = {}, {}

    def swap(prop, value):
        paint = prop.startswith("background")
        if not paint and prop not in ("color", "fill", "stroke") and not prop.startswith("border"):
            return value

        def one(m):
            h = m.group(0).lower()
            if h in ("#fff", "#ffffff"):
                # White rings are cut out of the page. A spinner's white edge sits on a filled button.
                return "var(--surface)" if paint or prop == "border" else m.group(0)
            if prop == "color" and h == "#0f2a33":
                return "var(--ink)"
            twin = dark_twin(h, paint or prop.startswith("border"))
            if not twin:
                return m.group(0)
            name = f"fixed-{'paint' if paint or prop.startswith('border') else 'text'}-{h[1:]}"
            light[name], dark[name] = h, twin
            return f"var(--{name})"

        value = re.sub(r"#[0-9a-fA-F]{3,8}\b", one, value)
        if paint:
            # See-through white over the page is paper; faint white on a dark panel is a tint and stays.
            value = re.sub(r"rgba\(255, 255, 255, (0?\.[5-9]\d*)\)", lambda m: f"color-mix(in srgb, var(--surface) {float(m.group(1)) * 100:g}%, transparent)", value)
            value = re.sub(r"var\(--(%s)\)" % "|".join(FILLS), r"var(--\1-fill)", value)
        return value

    for css in sorted((front / "src/styles").glob("*.css")):
        if css.name in SKIP_STYLES:
            continue
        s = css.read_text(encoding="utf-8")
        css.write_text(re.sub(r"(?<=[{;\s])([a-z-]+)(\s*:\s*)([^;{}]+)(?=[;}])", lambda m: m.group(1) + m.group(2) + swap(m.group(1), m.group(3)), s), encoding="utf-8")
    light.update({f"{k}-fill": v for k, v in FILLS.items()})
    # On a dark page a dark panel needs to stand out a little.
    dark["ink-fill"] = "#20404c"
    block = lambda sel, d: sel + " {\n" + "".join(f"  --{k}: {v};\n" for k, v in sorted(d.items())) + "}\n"
    out = front / "src/android/dark-colors.css"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("/* Written by scripts/apply_android_ui.py at build time. */\n" + block(":root", light) + block(':root[data-theme="dark"]', dark), encoding="utf-8")


def main():
    front = Path(sys.argv[1]).resolve()
    patch_code(front)
    dark_styles(front)
    print("Android screens added to the web frontend")


if __name__ == "__main__":
    main()
