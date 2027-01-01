/**
 * The phone's Back button. It closes what is open on top, then goes back one screen, then to Today.
 * Only Today itself (or the sign-in page) lets it leave the app. Called by MainActivity.java.
 */
const visible = (e: HTMLElement) => e.offsetParent !== null || e.getClientRects().length > 0;
const last = (find: string) => [...document.querySelectorAll<HTMLElement>(find)].filter(visible).pop();

/** Presses a button the page already has for this. */
function press(find: string): boolean {
  const button = last(find);
  button?.click();
  return !!button;
}

const route = () => window.location.hash.replace(/^#\/?/, "") || "today";

export function back(): boolean {
  // A sheet, the help panel, the tour or a menu on top of the page.
  const open = last('[role="dialog"]:not(.a-welcome), [role="alertdialog"]');
  if (open) {
    const close = open.querySelector<HTMLElement>('.modal-close, [aria-label^="Close"]');
    if (close) close.click();
    else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return true;
  }

  // Care homes: from a patient to the list, from a section to the dashboard.
  if (last(".enterprise-shell")) {
    if (press('.enterprise-shell [aria-label^="Back"], .enterprise-shell .back-link')) return true;
    const first = document.querySelector<HTMLElement>(".enterprise-shell nav .nav-item");
    if (!first || first.matches('.active, [aria-current="page"]')) return false;
    first.click();
    return true;
  }

  // Signing in or setting up: back to the form before this one.
  if (!last(".dashboard")) {
    const button = [...document.querySelectorAll<HTMLElement>("#root button")].find(
      (b) => visible(b) && /^(back|use a different email|start again|go to tended for families)/i.test(b.getAttribute("aria-label") || b.innerText.trim()),
    );
    button?.click();
    return !!button;
  }

  const from = route();
  if (from === "today") return false;
  if (last('[aria-label="Back"]')) {
    window.history.back();
    // Opened straight from a notification there is nothing to go back to.
    window.setTimeout(() => route() === from && (window.location.hash = "/today"), 200);
  } else window.location.hash = "/today";
  return true;
}

/** Exported to the page for MainActivity.java. */
export function setUpBack() {
  (window as unknown as { tendedBack: () => boolean }).tendedBack = back;
}
