import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { completeReset, listResets, requestReset, waitingResets } from "@/lib/password-reset";
import { returnInstallment, returnRepair } from "@/lib/returns";
import { activeListings, awardInstallmentPoints, followInstallmentImei, putBackInstallmentStock, takeInstallmentStock } from "@/lib/installments";
import { billRepair, changeRepairStatus } from "@/lib/repairs";
import { repairBilled, repairCharge, repairProfit } from "@/lib/repair-sales";
import { getSetting } from "@/lib/settings";
import { columnsFor, escpos, plain, rowLines, testReceipt, wrap } from "@/lib/receipt";
import { makeCustomer, makeRepair, makeStaff, makeVariant } from "./helpers";

let staffId = "";
beforeEach(async () => { staffId = (await makeStaff()).id; });
const points = async (id: string) => (await db.customer.findUniqueOrThrow({ where: { id } })).loyaltyPoints;

async function billedRepair(price = 10000, partsCost = 4000) {
  const c = await makeCustomer();
  const r = await makeRepair(c.id);
  await db.repairRequest.update({ where: { id: r.id }, data: { finalPrice: price, partsCost } });
  await billRepair(r.id, "CASH", staffId);
  return { c, r };
}
let n = 0;
async function installment(imei: string | null, customerId?: string) {
  return db.installmentSale.create({ data: { ref: `INS-S2-${Date.now()}-${n++}`, customerName: "Ali Khan", customerPhone: "03001234567", customerId, phoneModel: "Test Phone", imei, totalPrice: 60000, phoneValue: 60000, downPayment: 10000, monthlyPayment: 5000, durationMonths: 10, status: "ACTIVE", staffId } as never });
}

describe("returns for repairs", () => {
  it("a partial then a full refund leaves sales, profit and points right", async () => {
    const { c, r } = await billedRepair();
    const start = (await db.loyaltyTransaction.findMany({ where: { repairId: r.id, type: "EARN" } })).reduce((s, t) => s + t.points, 0);
    expect(start).toBeGreaterThan(0);
    const before = await points(c.id);
    const first = await returnRepair({ repairId: r.id, reason: "Fault came back", staffId, refund: 5000 });
    expect(first.pointsBack).toBe(Math.round(start / 2));
    let x = await db.repairRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect([repairBilled(x), repairCharge(x), repairProfit(x), x.returnedAt]).toEqual([10000, 5000, 1000, null]);
    await expect(returnRepair({ repairId: r.id, reason: "Too much", staffId, refund: 5001 })).rejects.toThrow(/more than/);
    await returnRepair({ repairId: r.id, reason: "Rest of it", staffId });
    x = await db.repairRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect([repairCharge(x), repairProfit(x)]).toEqual([0, -4000]);
    expect(x.returnedAt).not.toBeNull();
    expect(before - (await points(c.id))).toBe(start);
    await expect(returnRepair({ repairId: r.id, reason: "Again", staffId })).rejects.toThrow(/Nothing/);
    expect(await db.auditLog.count({ where: { action: "REPAIR_RETURNED", entityId: r.id } })).toBe(2);
  });
  it("cancelling after a partial refund takes back only the points still left", async () => {
    const { c, r } = await billedRepair();
    const earned = (await db.loyaltyTransaction.findMany({ where: { repairId: r.id, type: "EARN" } })).reduce((s, t) => s + t.points, 0);
    const before = await points(c.id);
    await returnRepair({ repairId: r.id, reason: "Part refund", staffId, refund: 5000 });
    await changeRepairStatus(r.id, "CANCELLED", staffId);
    expect(before - (await points(c.id))).toBe(earned);
  });
  it("reusable parts stop being a cost; an unbilled repair can't be refunded", async () => {
    const { r } = await billedRepair();
    await returnRepair({ repairId: r.id, reason: "Took part back", staffId, partsReusable: true });
    expect(repairProfit(await db.repairRequest.findUniqueOrThrow({ where: { id: r.id } }))).toBe(0);
    await expect(returnRepair({ repairId: (await makeRepair()).id, reason: "Nope", staffId })).rejects.toThrow(/isn't a sale/);
  });
});

describe("returns for installment phones", () => {
  it("takes the phone out of stock, and puts it back once on return with its points", async () => {
    const c = await makeCustomer();
    const imei = `35${String(Date.now()).padStart(13, "0")}`;
    const v = await makeVariant({ stock: 1 });
    await db.variant.update({ where: { id: v.id }, data: { imei } });
    const s = await installment(imei, c.id);
    await db.$transaction(async (tx) => { await takeInstallmentStock(tx, s, staffId); await awardInstallmentPoints(tx, s.id, staffId); });
    const stock = async () => (await db.variant.findUniqueOrThrow({ where: { id: v.id } })).stockQty;
    expect(await stock()).toBe(0);
    const earned = (await db.loyaltyTransaction.findMany({ where: { installmentSaleId: s.id, type: "EARN" } })).reduce((a, t) => a + t.points, 0);
    const before = await points(c.id);
    const r = await returnInstallment({ saleId: s.id, reason: "Faulty phone", staffId, refund: 10000 });
    expect(r.restocked).toBe(true);
    expect(await stock()).toBe(1);
    expect(before - (await points(c.id))).toBe(earned);
    expect((await db.installmentSale.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("RETURNED");
    await expect(returnInstallment({ saleId: s.id, reason: "Twice", staffId, refund: 0 })).rejects.toThrow(/already closed/);
    // A stale copy of the sale can't put a second phone on the shelf; points aren't given again.
    await db.$transaction((tx) => putBackInstallmentStock(tx, { ...s, variantId: v.id }, staffId, "again"));
    expect(await stock()).toBe(1);
    expect(await db.$transaction((tx) => awardInstallmentPoints(tx, s.id, staffId))).toBe(0);
    expect(await db.stockMovement.count({ where: { variantId: v.id, type: "RETURN" } })).toBe(1);
  });
  it("follows an IMEI added or corrected after the sale, and ignores an unchanged one", async () => {
    const [a, b] = [await makeVariant({ stock: 1 }), await makeVariant({ stock: 1 })];
    const im = [a, b].map((_, i) => `86${i}${String(Date.now()).padStart(12, "0")}`);
    await db.variant.update({ where: { id: a.id }, data: { imei: im[0] } });
    await db.variant.update({ where: { id: b.id }, data: { imei: im[1] } });
    const stock = async () => Promise.all([a, b].map(async (v) => (await db.variant.findUniqueOrThrow({ where: { id: v.id } })).stockQty));
    const { id } = await installment(null);
    const setImei = async (imei: string | null) => {
      const s = await db.installmentSale.findUniqueOrThrow({ where: { id } });
      await db.$transaction(async (tx) => { await tx.installmentSale.update({ where: { id }, data: { imei } }); await followInstallmentImei(tx, s, imei, staffId); });
    };
    await setImei(null);
    expect(await stock()).toEqual([1, 1]);
    await setImei(im[0]); // added later
    expect(await stock()).toEqual([0, 1]);
    await setImei(im[0]); // saved again, unchanged
    expect(await stock()).toEqual([0, 1]);
    await setImei(im[1]); // corrected
    expect(await stock()).toEqual([1, 0]);
    await returnInstallment({ saleId: id, reason: "Brought back", staffId, refund: 0 });
    expect(await stock()).toEqual([1, 1]);
    await setImei(im[0]); // a returned sale never takes stock again
    expect(await stock()).toEqual([1, 1]);
  });
  it("never invents stock for a phone that wasn't taken from it", async () => {
    const s = await installment(null);
    expect((await returnInstallment({ saleId: s.id, reason: "Changed mind", staffId, refund: 0 })).restocked).toBe(false);
  });
});

describe("password reset requests", () => {
  it("a customer saved by the shop gets a code and sets a first password", async () => {
    const c = await makeCustomer();
    await requestReset(c.phone);
    const row = (await listResets()).find((r) => r.customer.id === c.id)!;
    expect(row.status).toBe("WAITING");
    expect(row.customer.name).toBe(c.name);
    expect(row.code).toMatch(/^\d{6}$/);
    await completeReset(c.phone, row.code!, "NewPass123!");
    const after = await db.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.passwordHash).toBeTruthy();
    expect(after.passportJoinedAt).not.toBeNull();
    await expect(completeReset(c.phone, row.code!, "Another123!")).rejects.toThrow();
  });
  it("an unknown number is listed once, without a code, and isn't counted as waiting", async () => {
    const phone = `0311${String(Date.now()).slice(-7)}`;
    const waiting = await waitingResets();
    await requestReset(phone);
    await requestReset(phone);
    const rows = (await listResets()).filter((r) => r.customer.phone === phone);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "NO_ACCOUNT", code: null });
    expect(await waitingResets()).toBe(waiting);
    await expect(completeReset(phone, "", "NewPass123!")).rejects.toThrow();
  });
});

it("installment phones are listed cheapest first", async () => {
  const mk = (model: string, regularPrice: number, sortOrder: number) => db.installmentListing.create({ data: { model, regularPrice, sortOrder, downPayment: 0, durationMonths: 0, installmentTotal: 0 } as never });
  await mk("S2 dear", 90000, 1); await mk("S2 cheap", 20000, 9);
  const prices = (await activeListings()).map((l) => l.regularPrice);
  expect(prices).toEqual([...prices].sort((a, b) => a - b));
});

describe("receipts for thermal printers", () => {
  const text = (b: Uint8Array) => String.fromCharCode(...b);
  it("turns fancy characters into plain ones", () => {
    expect(plain("Rs\u00a01,500 — Grade A · “x” ×2")).toBe('Rs 1,500 - Grade A - "x" x2');
    expect(plain("علی")).toBe("???");
  });
  it("keeps every line inside the paper", () => {
    for (const [width, scale] of [[58, 100], [58, 80], [80, 100], [80, 80]]) {
      const cols = columnsFor(width, scale < 90);
      expect(rowLines("A very long product name that must wrap somewhere sensible", "Rs 123,456", cols).every((l) => l.length <= cols)).toBe(true);
      expect(wrap("x".repeat(100), cols).every((l) => l.length <= cols)).toBe(true);
      const out = text(escpos(testReceipt({ address: "Shop #30, Ghouri Mobile Mall", phone: "0334 6888696" }), { width, scale }));
      expect(out).toContain("-".repeat(cols));
      expect(out).not.toContain("-".repeat(cols + 1));
      expect(out).toContain("TOTAL");
    }
  });
  it("starts with a reset and cuts the paper at both sizes; default is 58 mm", async () => {
    const a = escpos([{ t: "rule" }], { width: 80, scale: 100 }), b = escpos([{ t: "rule" }], { width: 58, scale: 100 });
    expect([...a.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...a.slice(-4)]).toEqual([0x1d, 0x56, 0x42, 0]);
    expect([...b.slice(-7)]).toEqual([0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0]);
    expect(await getSetting("receiptPrinter")).toEqual({ width: 58, margin: 4, scale: 100 });
  });
});
