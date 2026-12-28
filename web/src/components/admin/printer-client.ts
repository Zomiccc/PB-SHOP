"use client";

/**
 * Bluetooth printing from the browser (28 Dec 2026). Two ways, because receipt printers use two kinds of Bluetooth:
 *  - RAWBT: the free Android app "RawBT" talks to the printer. Works with ordinary (Classic) Bluetooth printers too.
 *  - BLE: the browser talks to the printer itself (Chrome on Android or a computer; Bluetooth Low Energy printers only).
 * Which one is used is saved on this phone or computer, since each device is paired with its own printer.
 */
export type PrintMethod = "WINDOW" | "RAWBT" | "BLE";
export type DevicePrinter = { method: PrintMethod; name?: string };

const KEY = "pb-printer";
export function readDevicePrinter(): DevicePrinter {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as DevicePrinter | null;
    if (d && ["WINDOW", "RAWBT", "BLE"].includes(d.method)) return d;
  } catch {}
  return { method: "WINDOW" };
}
export function saveDevicePrinter(d: DevicePrinter) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {}
}

export const isAndroid = () => /Android/i.test(navigator.userAgent);

/** Hands the receipt to the RawBT app; without the app, Android opens its Play Store page. */
export function printWithRawBt(bytes: Uint8Array) {
  if (!isAndroid()) throw new Error("The RawBT app works on Android phones and tablets only");
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  location.href = `intent:base64,${btoa(bin)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}

// Only the parts of Web Bluetooth used here (not in TypeScript's own DOM types).
type Characteristic = { uuid: string; properties: { write: boolean; writeWithoutResponse: boolean }; writeValueWithResponse(v: BufferSource): Promise<void>; writeValueWithoutResponse(v: BufferSource): Promise<void> };
type Gatt = { connected: boolean; connect(): Promise<Gatt>; getPrimaryServices(): Promise<{ getCharacteristics(): Promise<Characteristic[]> }[]> };
type BtDevice = { name?: string; gatt?: Gatt };
type Bt = { requestDevice(o: unknown): Promise<BtDevice> };
const bluetooth = () => (navigator as unknown as { bluetooth?: Bt }).bluetooth;
export const canUseBle = () => !!bluetooth();

/** Services receipt printers are known to use; the browser only lets a page open services it named. */
const SERVICES = ["000018f0-0000-1000-8000-00805f9b34fb", "49535343-fe7d-4ae5-8fa9-9fafd205e455", "e7810a71-73ae-499d-8c15-faa9aef0c3f2", "0000ff00-0000-1000-8000-00805f9b34fb", "0000ffe0-0000-1000-8000-00805f9b34fb", "0000fee7-0000-1000-8000-00805f9b34fb", "6e400001-b5a3-f393-e0a9-e50e24dcca9e"];
/** The channels that take print data, where a printer has several that can be written to. */
const PRINT_CHANNELS = ["00002af1", "49535343-8841", "bef8d6c9", "0000ff02", "0000ffe1", "0000fec7", "6e400002"];

let device: BtDevice | null = null; // stays connected while the page is open

/** Shows the browser's list of nearby printers. Must be called straight from a tap. */
export async function chooseBlePrinter(name?: string) {
  const bt = bluetooth();
  if (!bt) throw new Error("This browser can't connect to Bluetooth printers. Use Chrome on Android, or choose the RawBT app.");
  try {
    device = await bt.requestDevice({ ...(name ? { filters: [{ name }] } : { acceptAllDevices: true }), optionalServices: SERVICES });
  } catch (e) {
    if (e instanceof DOMException && e.name === "NotFoundError") throw new Error("No printer was chosen. Check it is on and near you.");
    throw e;
  }
  return device.name ?? "Bluetooth printer";
}

export async function printWithBle(bytes: Uint8Array, name?: string) {
  if (!device) await chooseBlePrinter(name);
  const gatt = device?.gatt;
  if (!gatt) throw new Error("This printer can't be used directly. Choose the RawBT app instead.");
  let found: Characteristic[] = [];
  try {
    if (!gatt.connected) await gatt.connect();
    for (const s of await gatt.getPrimaryServices()) found.push(...(await s.getCharacteristics()));
  } catch {
    device = null;
    throw new Error("Couldn't connect to the printer. Turn it off and on and try again — or choose the RawBT app, which works with more printers.");
  }
  found = found.filter((c) => c.properties.write || c.properties.writeWithoutResponse);
  const channel = found.find((c) => PRINT_CHANNELS.some((p) => c.uuid.startsWith(p))) ?? found[0];
  if (!channel) throw new Error("This device doesn't accept receipts directly. Choose the RawBT app instead.");
  // Small pieces: cheap printers lose data when it comes too fast.
  for (let i = 0; i < bytes.length; i += 100) {
    const part = bytes.slice(i, i + 100);
    if (channel.properties.write) await channel.writeValueWithResponse(part);
    else {
      await channel.writeValueWithoutResponse(part);
      await new Promise((r) => setTimeout(r, 25));
    }
  }
}
