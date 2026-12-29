/**
 * One description of a receipt, printed two ways (28 Dec 2026): on the page (normal print window) and as
 * ESC/POS commands, the language of thermal receipt printers (Bluetooth). Safe in the browser and on the server.
 */
export type ReceiptLine =
  | { t: "text"; v: string; align?: "center"; bold?: boolean; big?: boolean; small?: boolean }
  | { t: "row"; l: string; r: string; bold?: boolean; big?: boolean }
  | { t: "rule" };

export type PrinterSettings = { width: number; margin: number; scale: number };
export const RECEIPT_WIDTHS = [58, 80] as const;

/** Letters across the paper: 58 mm printers print 384 dots, 80 mm ones 576 — 12 dots a letter (9 in the small font). */
export const columnsFor = (width: number, smallFont = false) => (width === 58 ? (smallFont ? 42 : 32) : smallFont ? 64 : 48);

/** Thermal printers know plain letters only: fancy dashes, quotes and spaces become simple ones, anything else "?". */
export function plain(s: string) {
  return s
    .replace(/[\u00a0\u2000-\u200a\u202f]/g, " ")
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u00b7\u2022]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00d7/g, "x")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e\n]/g, "?");
}

/** Words wrapped to the paper; a word longer than the line is cut. */
export function wrap(text: string, cols: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (let word of para.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length <= cols) {
        line += ` ${word}`;
        continue;
      }
      if (line) out.push(line);
      while (word.length > cols) {
        out.push(word.slice(0, cols));
        word = word.slice(cols);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

/** Name on the left, amount on the right; a long name wraps and the amount sits on its last line. */
export function rowLines(l: string, r: string, cols: number): string[] {
  const left = wrap(l, Math.max(8, cols - r.length - 1));
  return left.map((x, i) => (i === left.length - 1 ? x + " ".repeat(Math.max(1, cols - x.length - r.length)) + r : x));
}

/** The receipt as bytes for a thermal printer. */
export function escpos(lines: ReceiptLine[], s: Pick<PrinterSettings, "width" | "scale">): Uint8Array {
  const smallFont = s.scale < 90;
  const cols = columnsFor(s.width, smallFont);
  const out: number[] = [];
  const cmd = (...b: number[]) => out.push(...b);
  const print = (x: string) => {
    for (const c of x) out.push(c.charCodeAt(0));
    out.push(0x0a);
  };
  cmd(0x1b, 0x40); // start clean
  cmd(0x1b, 0x4d, smallFont ? 1 : 0); // font
  for (const line of lines) {
    if (line.t === "rule") {
      print("-".repeat(cols));
      continue;
    }
    cmd(0x1b, 0x61, line.t === "text" && line.align === "center" ? 1 : 0);
    cmd(0x1b, 0x45, line.bold ? 1 : 0);
    cmd(0x1d, 0x21, line.big ? 0x01 : 0x00); // big = double height, so the columns still line up
    const rows = line.t === "row" ? rowLines(plain(line.l), plain(line.r), cols) : wrap(plain(line.v), cols);
    for (const x of rows) print(x);
    cmd(0x1d, 0x21, 0x00);
  }
  cmd(0x1b, 0x45, 0, 0x1b, 0x61, 0);
  cmd(0x1b, 0x64, 4); // feed past the tear bar
  cmd(0x1d, 0x56, 0x42, 0x00); // cut: the shop's 58 mm Xprinter XP-Q90EC has a cutter too
  return Uint8Array.from(out);
}

/** Shop details at the top of every receipt. */
export const receiptHead = (b: { address: string; phone: string }): ReceiptLine[] => [
  { t: "text", v: "PB MOBILES", align: "center", bold: true, big: true },
  { t: "text", v: "& Repairing Lab", align: "center" },
  { t: "text", v: b.address, align: "center" },
  { t: "text", v: b.phone, align: "center" },
  { t: "rule" },
];

/** What Test print prints. */
export const testReceipt = (b: { address: string; phone: string }): ReceiptLine[] => [
  ...receiptHead(b),
  { t: "text", v: "TEST PRINT", align: "center", bold: true },
  { t: "row", l: "1 x Fast charger", r: "Rs 1,500" },
  { t: "row", l: "2 x Phone cover with a long name to check wrapping", r: "Rs 2,000" },
  { t: "rule" },
  { t: "row", l: "TOTAL", r: "Rs 3,500", bold: true, big: true },
  { t: "text", v: "If both edges are readable, the size is right.", align: "center", small: true },
];
