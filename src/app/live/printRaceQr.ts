import { shareLink } from "@/services/live/liveClient";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A4 page with the race's existing public link as a large QR; opens the browser's print dialog. */
export async function printRaceQr(raceUuid: string, name: string, date: string): Promise<void> {
  const info = await shareLink(raceUuid);
  if (!info.published) throw new Error("not_published");
  const qr = (await import("qrcode")).toDataURL(info.url, { margin: 2, width: 900, errorCorrectionLevel: "M" });
  const img = await qr;
  const brandUrl = `${window.location.origin}${import.meta.env.BASE_URL}brand/wordmark-black.svg`;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.dataset.testid = "print-frame";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)}</title><style>
@page{size:A4;margin:15mm}body{margin:0;font-family:Arial,sans-serif;color:#000;text-align:center}
.brand{margin-top:10mm}.brand img{width:90mm;height:auto}
h1{font-size:30pt;margin:14mm 0 2mm}.date{font-size:18pt;margin:0 0 10mm}
img[alt="QR"]{width:150mm;height:150mm}.url{font-size:13pt;word-break:break-all;margin-top:8mm}
.hint{font-size:14pt;margin-top:6mm}</style></head><body>
<div class="brand"><img src="${brandUrl}" alt="COMMISSAIRE"></div><h1 dir="auto">${esc(name)}</h1><p class="date">${esc(date)}</p>
<img src="${img}" alt="QR"><p class="hint">Scan to follow the race</p><p class="url">${esc(info.url)}</p></body></html>`;
  document.body.appendChild(frame);
}
