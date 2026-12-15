/**
 * A plain table document (rider list, organizer report) the commissaire can hand on:
 * shared / downloaded as CSV (UTF-8 BOM so Excel reads Hebrew), or printed / saved
 * as PDF through the browser. CSV, not xlsx: phones' share sheets accept it.
 */
export interface DocSection {
  title?: string;
  /** A larger heading above the section (a wave). */
  group?: string;
  /** A list of one-line records: no column header row, no cell borders. */
  compact?: boolean;
  columns: string[];
  rows: (string | number)[][];
}
export interface TableDoc {
  fileName: string;
  title: string;
  sections: DocSection[];
}

const csvCell = (v: string | number): string => {
  let s = String(v);
  // A name typed as "=..." must not run as a spreadsheet formula.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(doc: TableDoc): string {
  const lines: string[] = [];
  doc.sections.forEach((s, i) => {
    if (i > 0) lines.push("");
    if (s.group) lines.push(csvCell(s.group));
    if (s.title) lines.push(csvCell(s.title));
    if (!s.compact) lines.push(s.columns.map(csvCell).join(","));
    for (const row of s.rows) lines.push(row.map(csvCell).join(","));
  });
  return "﻿" + lines.join("\r\n") + "\r\n";
}

const esc = (v: string | number) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The brand wordmark for printed pages (absolute URL: the print frame has no base). Nothing outside a browser. */
const brandImg = () =>
  typeof window === "undefined" ? "" : `<img src="${window.location.origin}${import.meta.env.BASE_URL}brand/wordmark-black.svg" alt="COMMISSAIRE" style="height:9mm;width:auto;margin:0 0 6px">`;

export function toHtml(doc: TableDoc, rtl = false): string {
  const sections = doc.sections
    .map((s) =>
      `${s.group ? `<h2 dir="auto">${esc(s.group)}</h2>` : ""}${s.title ? `<h3 dir="auto">${esc(s.title)}</h3>` : ""}` +
      (s.compact ? `<table class="compact">` : `<table><thead><tr>${s.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>`) +
      `<tbody>${s.rows.map((r) => `<tr>${r.map((c) => `<td dir="auto">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`)
    .join("");
  return `<!DOCTYPE html><html dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>
body{font-family:Arial,sans-serif;color:#000;margin:12mm;font-size:12px}
h1{font-size:18px;margin:0 0 8px}h2{font-size:15px;margin:14px 0 4px;border-bottom:2px solid #000}h3{font-size:12px;margin:8px 0 2px}
h2,h3{break-after:avoid}table.compact{width:auto;min-width:60%}table.compact td{font-size:12px;border:0;border-bottom:1px solid #ddd;padding:1px 14px 1px 0}
table{width:100%;border-collapse:collapse}th,td{font-size:11px;border:1px solid #999;padding:3px 4px;text-align:start;white-space:pre-wrap}
thead{display:table-header-group}tr{break-inside:avoid}
</style></head><body>${brandImg()}<h1 dir="auto">${esc(doc.title)}</h1>${sections}</body></html>`;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "list";

/** Phone share sheet where it takes files, otherwise a download. */
export async function shareDoc(doc: TableDoc): Promise<"shared" | "downloaded" | "cancelled"> {
  const name = `${safeName(doc.fileName)}.csv`;
  const file = new File([toCsv(doc)], name, { type: "text/csv" });
  if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: doc.title });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
      // Refused by the browser: fall back to the download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

/** The browser's print dialog (which also saves as PDF), without leaving the screen. */
export function printDoc(doc: TableDoc): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.dataset.testid = "print-frame";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = toHtml(doc, document.documentElement.dir === "rtl");
  document.body.appendChild(frame);
}
