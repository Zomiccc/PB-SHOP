"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/format";
import { escpos, type PrinterSettings, type ReceiptLine } from "@/lib/receipt";
import { printWithBle, printWithRawBt, readDevicePrinter } from "./printer-client";

/** The receipt on screen, exactly as wide as the paper; the print page is made the same size, so there is never a second one. */
export function ReceiptPaper({ lines, settings, page = true }: { lines: ReceiptLine[]; settings: PrinterSettings; page?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [mm, setMm] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || !page) return;
    const measure = () => setMm(Math.ceil((el.getBoundingClientRect().height * 25.4) / 96) + 2);
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, [page]);
  const base = (settings.width === 58 ? 10.5 : 12) * (settings.scale / 100);
  const size = (k: number) => ({ fontSize: `${(base * k).toFixed(2)}px` });
  return (
    <>
      {page && mm > 0 && <style>{`@page { size: ${settings.width}mm ${Math.max(mm, settings.width + 1)}mm; margin: 0; }`}</style>}
      <div ref={ref} className={cn("receipt-paper mx-auto bg-white font-mono leading-snug text-black", !page && "rounded shadow-lg")} style={{ width: `${settings.width}mm`, padding: `${page ? 2 : 4}mm ${settings.margin}mm`, ...size(1) }}>
        {lines.map((l, i) =>
          l.t === "rule" ? (
            <p key={i} className="my-1.5 border-t border-dashed border-black" />
          ) : l.t === "row" ? (
            <p key={i} className={cn("flex justify-between gap-2", l.bold && "font-bold")} style={size(l.big ? 1.2 : 1)}><span className="min-w-0 break-words">{l.l}</span><span className="shrink-0">{l.r}</span></p>
          ) : (
            <p key={i} className={cn("whitespace-pre-line break-words", l.align === "center" && "text-center", l.bold && "font-bold")} style={size(l.big ? 1.35 : l.small ? 0.85 : 1)}>{l.v}</p>
          ),
        )}
      </div>
    </>
  );
}

/** Prints the way this phone or computer is set up in Printer settings. */
export function PrintReceipt({ lines, settings, label = "Print", windowHref }: { lines: ReceiptLine[]; settings: PrinterSettings; label?: string; /** Where the normal print window prints from, when this page is more than the receipt. */ windowHref?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bluetooth, setBluetooth] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- saved on the device, only readable in the browser
  useEffect(() => setBluetooth(readDevicePrinter().method !== "WINDOW"), []);

  const printWindow = () => (windowHref ? void window.open(windowHref, "_blank") : window.print());

  async function print() {
    const d = readDevicePrinter();
    setMsg(null);
    if (d.method === "WINDOW") return printWindow();
    setBusy(true);
    try {
      const bytes = escpos(lines, settings);
      if (d.method === "RAWBT") printWithRawBt(bytes);
      else await printWithBle(bytes, d.name);
      setMsg({ ok: true, text: "Sent to the printer." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't print" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="text-center font-sans print:hidden">
      <div className="flex flex-wrap items-center justify-center gap-4">
        <button type="button" onClick={print} disabled={busy} className="btn btn-primary !py-2 !text-sm disabled:opacity-60">{busy ? "Printing…" : label}</button>
        {bluetooth && <button type="button" onClick={printWindow} className="text-sm underline">Normal print window</button>}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={cn("mx-auto mt-3 max-w-sm text-sm", msg.ok ? "text-emerald-600" : "text-red")}>{msg.text}</p>}
    </div>
  );
}
