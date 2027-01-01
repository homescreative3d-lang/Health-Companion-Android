/** Sending a list or report out of the app. Android's own share sheet decides where it goes. */
import { isAndroidApp, TendedNative } from "../native/tendedNative";

export async function shareText(title: string, text: string): Promise<void> {
  if (isAndroidApp()) await TendedNative.shareText({ title, text });
  else if (navigator.share) await navigator.share({ title, text }).catch(() => {});
  else await navigator.clipboard.writeText(text);
}

const base64 = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).split(",")[1] || "");
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });

export async function shareFile(name: string, blob: Blob): Promise<void> {
  // Android's file names can't hold every character.
  const safe = name.replace(/[^\p{L}\p{N}. _-]/gu, " ").trim();
  if (isAndroidApp())
    return TendedNative.shareFile({
      name: safe,
      mime: blob.type || "application/octet-stream",
      data: await base64(blob),
    });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = safe;
  a.click();
}

/** A plain A4 page: a title, then lines. A line that starts with "# " is a heading. */
export async function sharePdf(name: string, title: string, lines: string[]): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();
  let y = 20;
  const write = (text: string, size: number, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
    // The built-in PDF font has no fraction signs.
    const plain = text.replace(/[½¼¾⅓⅔⅛]/g, (c) => ` ${c.normalize("NFKD").replace("⁄", "/")}`);
    for (const line of doc.splitTextToSize(plain, 178) as string[]) {
      if (y > 280) {
        doc.addPage();
        y = 20;
      }
      doc.text(line, 16, y);
      y += size * 0.5;
    }
  };
  write(title, 17, true);
  y += 2;
  for (const l of lines) {
    if (l.startsWith("# ")) {
      y += 3;
      write(l.slice(2), 12, true);
    } else write(l || " ", 10.5);
  }
  await shareFile(`${name}.pdf`, doc.output("blob"));
}

/** Android's web view can't save files, so a download from any web screen goes to the share sheet. */
export function setUpDownloads() {
  if (!isAndroidApp()) return;
  const send = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (event) {
    if (event.type !== "click" || !this.download || !this.href.startsWith("blob:"))
      return send.call(this, event);
    const name = this.download;
    void fetch(this.href)
      .then((r) => r.blob())
      .then((b) => shareFile(name, b));
    return true;
  };
}
