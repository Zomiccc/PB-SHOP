"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/format";
import { testReceipt, type PrinterSettings } from "@/lib/receipt";
import { Field, Panel } from "./Primitives";
import { ActionForm, Submit } from "./ui";
import { PrintReceipt, ReceiptPaper } from "./Receipt";
import { canUseBle, chooseBlePrinter, isAndroid, readDevicePrinter, saveDevicePrinter, type DevicePrinter, type PrintMethod } from "./printer-client";
import { savePrinterSettingsAction } from "@/app/admin/_actions/operations";

const METHODS: { key: PrintMethod; title: string; text: string }[] = [
  { key: "RAWBT", title: "Bluetooth — RawBT app", text: "Best for most receipt printers, including the Xprinter XP-Q90EC (58 mm). Android only: install the free “RawBT” app, pair your printer in it once, and receipts print from here." },
  { key: "BLE", title: "Bluetooth — direct", text: "No app needed, but only newer (Bluetooth Low Energy) printers work. Use Chrome. You may be asked to pick the printer again after the page is closed." },
  { key: "WINDOW", title: "Normal print window", text: "For printers already added to this phone or computer (USB, Wi-Fi or a print app)." },
];

/** Printer settings (28 Dec 2026): how this device prints, the paper size for the whole shop, and a test print. */
export function PrinterSetup({ settings, shop }: { settings: PrinterSettings; shop: { address: string; phone: string } }) {
  const [device, setDevice] = useState<DevicePrinter>({ method: "WINDOW" });
  const [size, setSize] = useState(settings);
  const [unnamed, setUnnamed] = useState(false); // chosen, but the printer gives no name
  const [note, setNote] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- saved on the device, only readable in the browser
  useEffect(() => setDevice(readDevicePrinter()), []);

  function remember(d: DevicePrinter) {
    saveDevicePrinter(d);
    setDevice(d);
  }
  async function pick(method: PrintMethod) {
    setNote(null);
    remember({ method, name: method === device.method ? device.name : undefined });
    if (method === "RAWBT" && !isAndroid()) setNote("RawBT works on Android phones and tablets. Open this page on the phone you print from.");
    if (method === "BLE" && !canUseBle()) setNote("This browser can't connect to Bluetooth printers directly. Use Chrome on Android, or choose the RawBT app.");
  }
  async function choose() {
    setNote(null);
    try {
      const name = await chooseBlePrinter();
      remember({ method: "BLE", name });
      setUnnamed(!name);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't choose the printer");
    }
  }
  const lines = testReceipt(shop);
  const num = (k: "margin" | "scale") => (e: React.ChangeEvent<HTMLInputElement>) => setSize({ ...size, [k]: Number(e.target.value) });

  return (
    <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
      <div className="space-y-6 print:hidden">
        <Panel title="1. Printer on this phone or computer">
          <div className="space-y-2" role="radiogroup" aria-label="How to print">
            {METHODS.map((m) => (
              <button key={m.key} type="button" role="radio" aria-checked={device.method === m.key} onClick={() => pick(m.key)} className={cn("block w-full rounded-xl px-4 py-3 text-left ring-1 transition", device.method === m.key ? "bg-gold/10 ring-2 ring-gold" : "bg-white/5 ring-white/10 hover:ring-gold/60")}>
                <span className="block text-sm font-semibold">{m.title}{device.method === m.key && <span className="text-gold"> ✓</span>}</span>
                <span className="mt-0.5 block text-xs text-muted">{m.text}</span>
              </button>
            ))}
          </div>
          {device.method === "BLE" && (
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
              <button type="button" onClick={choose} className="btn btn-gold !py-2 !text-sm">Choose printer</button>
              <span className="text-muted">{device.name ? <>Chosen: <b className="text-ink">{device.name}</b></> : unnamed ? <>Chosen: <b className="text-ink">Bluetooth printer</b></> : "No printer chosen yet"}</span>
            </div>
          )}
          {note && <p role="alert" className="mt-3 text-sm text-red">{note}</p>}
          <p className="mt-3 text-xs text-muted">Saved on this device only, so set it once on each phone you print from.</p>
        </Panel>

        <Panel title="2. Receipt size (whole shop)">
          <ActionForm action={savePrinterSettingsAction} className="space-y-4">
            <fieldset>
              <legend className="text-sm font-semibold">Paper width</legend>
              <div className="mt-2 flex gap-2">
                {[58, 80].map((w) => (
                  <label key={w} className={cn("cursor-pointer rounded-xl px-5 py-3 text-sm font-semibold ring-1", size.width === w ? "bg-gold/10 text-gold ring-2 ring-gold" : "bg-white/5 ring-white/10")}>
                    <input type="radio" name="width" value={w} checked={size.width === w} onChange={() => setSize({ ...size, width: w })} className="sr-only" />{w} mm
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Side margins (mm)" hint="0 to 10. Normal print window only."><input name="margin" type="number" min={0} max={10} step={1} value={size.margin} onChange={num("margin")} className="field" /></Field>
              <Field label="Text size (%)" hint="70 to 130. By Bluetooth, below 90 uses the printer's small letters."><input name="scale" type="number" min={70} max={130} step={5} value={size.scale} onChange={num("scale")} className="field" /></Field>
            </div>
            <Submit>Save as default</Submit>
          </ActionForm>
        </Panel>
      </div>

      <Panel title="3. Test print" className="print:p-0 print:shadow-none">
        <div className="mb-5"><PrintReceipt lines={lines} settings={size} label="Test print" windowHref={`/admin/printer/test?width=${size.width}&margin=${size.margin}&scale=${size.scale}`} /></div>
        <div className="overflow-x-auto pb-4"><ReceiptPaper lines={lines} settings={size} page={false} /></div>
        <p className="text-xs text-muted print:hidden">Uses the size shown here, even before you save it.</p>
      </Panel>
    </div>
  );
}
