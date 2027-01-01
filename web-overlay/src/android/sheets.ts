/**
 * Lets every pop-up sheet follow the finger. Drag the top of a sheet to any height and it stays
 * there; pull it down to close. Works on the `.modal` element, so all dialogs get it.
 *
 * - A sheet made taller opens tall next time. One made smaller opens at its normal size again, so
 *   nothing important starts out hidden.
 * - A sheet with something typed in it doesn't close by dragging: that would lose the text.
 * - The Close button and Escape still work for people who don't drag.
 */
const tall = new Map<string, number>();
const SNAP = 24;
const FLICK = 0.5; // px per ms

type Drag = {
  sheet: HTMLElement;
  x: number;
  y: number;
  height: number;
  normal: number;
  max: number;
  /** Started on the top of the sheet, which always drags. */
  top: boolean;
  on: boolean;
  lastY: number;
  lastAt: number;
  speed: number;
};
let drag: Drag | null = null;

const nameOf = (s: HTMLElement) => s.querySelector("h2")?.textContent ?? "";
const bodyOf = (s: HTMLElement) => s.querySelector<HTMLElement>(".modal-body");
const isPhone = () => window.matchMedia("(max-width: 639px)").matches;

/** Height the sheet takes by itself, and the most it may take. */
function limits(s: HTMLElement) {
  const now = s.style.height;
  s.style.height = "";
  const normal = s.offsetHeight;
  s.style.height = "200vh";
  const max = s.offsetHeight;
  s.style.height = now;
  return { normal, max };
}

function settle(s: HTMLElement, height: number, done?: () => void) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!still) s.classList.add("settling");
  s.style.height = `${height}px`;
  window.setTimeout(
    () => {
      s.classList.remove("settling");
      done?.();
    },
    still ? 0 : 200,
  );
}

function keep(d: Drag, height: number) {
  const normal = Math.abs(height - d.normal) < SNAP;
  const h = normal ? d.normal : Math.min(height, d.max);
  if (h > d.normal + SNAP) tall.set(nameOf(d.sheet), h);
  else tall.delete(nameOf(d.sheet));
  settle(d.sheet, h, () => {
    if (normal) d.sheet.style.height = ""; // free to grow with its content again
  });
}

function close(d: Drag) {
  const button = d.sheet.querySelector<HTMLElement>(".modal-close");
  if (!button || d.sheet.dataset.typed) return keep(d, d.normal);
  settle(d.sheet, 0, () => {
    button.click();
    // Still here: the dialog asked something or refused to close.
    window.setTimeout(() => d.sheet.isConnected && (d.sheet.style.height = ""), 50);
  });
}

function start(target: EventTarget | null, x: number, y: number) {
  const el = target instanceof Element ? target : null;
  const sheet = el?.closest<HTMLElement>(".modal");
  if (!el || !sheet || !isPhone() || drag) return;
  const top = !!el.closest(".modal-head") && !el.closest("button");
  if (!top && el.closest("input, select, textarea, button, a")) {
    // A tap on a control stays a tap, but a clear pull down from it may still move the sheet.
    if (el.closest("input, select, textarea")) return;
  }
  drag = {
    sheet,
    x,
    y,
    height: sheet.offsetHeight,
    ...limits(sheet),
    top,
    on: false,
    lastY: y,
    lastAt: Date.now(),
    speed: 0,
  };
}

function move(x: number, y: number, e: Event) {
  const d = drag;
  if (!d) return;
  if (!d.sheet.isConnected) return void (drag = null);
  if (!d.on) {
    const dy = y - d.y;
    if (Math.abs(dy) < 8 && Math.abs(x - d.x) < 8) return;
    const atTop = (bodyOf(d.sheet)?.scrollTop ?? 0) <= 0;
    if (Math.abs(dy) <= Math.abs(x - d.x) || !(d.top || (atTop && dy > 0)))
      return void (drag = null); // a sideways swipe or ordinary scrolling
    d.on = true;
    d.y = y;
  }
  if (e.cancelable) e.preventDefault();
  const now = Date.now();
  if (now - d.lastAt > 12) {
    d.speed = (y - d.lastY) / (now - d.lastAt);
    d.lastY = y;
    d.lastAt = now;
  }
  d.sheet.style.height = `${Math.max(0, Math.min(d.max, d.height - (y - d.y)))}px`;
}

function end() {
  const d = drag;
  drag = null;
  if (!d?.on) return;
  const height = d.sheet.offsetHeight;
  const speed = Date.now() - d.lastAt > 90 ? 0 : d.speed;
  if (speed > FLICK) return d.height > d.normal + SNAP ? keep(d, d.normal) : close(d);
  if (speed < -FLICK) return keep(d, d.max);
  if (height < Math.max(110, Math.min(d.height, d.normal) / 2)) return close(d);
  keep(d, height);
}

export function setUpSheets() {
  document.addEventListener(
    "touchstart",
    (e) => e.touches.length === 1 && start(e.target, e.touches[0].clientX, e.touches[0].clientY),
    { passive: true },
  );
  document.addEventListener(
    "touchmove",
    (e) => move(e.touches[0].clientX, e.touches[0].clientY, e),
    { passive: false },
  );
  document.addEventListener("touchend", end);
  document.addEventListener("touchcancel", end);
  document.addEventListener("input", (e) => {
    const sheet = e.target instanceof Element && e.target.closest<HTMLElement>(".modal");
    if (sheet) sheet.dataset.typed = "1";
  });
  // Open at the height it was left at, if that was taller.
  new MutationObserver((changes) => {
    for (const node of changes.flatMap((c) => [...c.addedNodes])) {
      const sheet = node instanceof Element ? node.querySelector<HTMLElement>(".modal") : null;
      const h = sheet && isPhone() ? tall.get(nameOf(sheet)) : undefined;
      if (sheet && h) sheet.style.height = `${h}px`;
    }
  }).observe(document.body, { childList: true });
}
