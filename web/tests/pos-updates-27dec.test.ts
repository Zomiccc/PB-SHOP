/** PB Mobiles POS updates (27 Dec 2026): repair billing, Back Office profit, plan choices, reset codes, customer records. */
import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { backOfficeSummary, installmentProfit } from "@/lib/back-office";
import { customerForPhone } from "@/lib/customers";
import { customerPlans, downPercent } from "@/lib/installment-plans";
import { completeReset, listResets, requestReset } from "@/lib/password-reset";
import { createPosSale } from "@/lib/pos";
import { repairSaleDate } from "@/lib/repair-sales";
import { billRepair, changeRepairStatus } from "@/lib/repairs";
import { financeReport } from "@/lib/reports";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { makeCustomer, makeRepair, makeStaff, makeVariant } from "./helpers";

const earned = async (repairId: string) => (await db.loyaltyTransaction.findMany({ where: { repairId, type: "EARN" } })).map((t) => t.points);

describe("Repair sale receipt", () => {
  it("counts as a sale and gives points at once — and only once when it is later completed", async () => {
    const staff = await makeStaff();
    const c = await makeCustomer();
    const r = await makeRepair(c.id);
    await db.repairRequest.update({ where: { id: r.id }, data: { finalPrice: 5000, partsCost: 2000, status: "RECEIVED" } });
    const billed = await billRepair(r.id, "CASH", staff.id);
    expect(billed.status).toBe("RECEIVED");
    expect(repairSaleDate(billed)).toEqual(billed.billedAt);
    expect(await earned(r.id)).toEqual([50]);
    await changeRepairStatus(r.id, "COMPLETED", staff.id);
    expect(await earned(r.id)).toEqual([50]);
    await expect(billRepair(r.id, "CASH", staff.id)).rejects.toThrow(/already has a sale receipt/);
    const done = await db.repairRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(repairSaleDate(done)).toEqual(billed.billedAt);
  });

  it("needs a price, and a cancelled repair is no sale and gives its points back", async () => {
    const staff = await makeStaff();
    const c = await makeCustomer();
    const r = await makeRepair(c.id);
    await expect(billRepair(r.id, "CASH", staff.id)).rejects.toThrow(/price/);
    await db.repairRequest.update({ where: { id: r.id }, data: { finalPrice: 3000 } });
    await billRepair(r.id, "CARD", staff.id);
    await changeRepairStatus(r.id, "CANCELLED", staff.id);
    expect(repairSaleDate(await db.repairRequest.findUniqueOrThrow({ where: { id: r.id } }))).toBeNull();
    const lots = await db.loyaltyTransaction.findMany({ where: { repairId: r.id } });
    expect(lots.reduce((s, t) => s + t.points, 0)).toBe(0);
  });
});

describe("Back Office", () => {
  it("adds repair and installment profit, and leaves out phones whose cost isn't known", async () => {
    const staff = await makeStaff("SUPER_ADMIN");
    // A period of its own, so other tests' sales don't mix in.
    const day = new Date(Date.UTC(2001, 0, 1) + Math.floor(Math.random() * 5000) * 86400_000);
    const from = new Date(day.getTime() - 3600_000), to = new Date(day.getTime() + 3600_000);
    const r = await makeRepair();
    await db.repairRequest.update({ where: { id: r.id }, data: { finalPrice: 5000, partsCost: 2000, rewardDiscount: 500, billedAt: day, status: "READY" } });
    const base = { customerName: "A", customerPhone: "03001234567", phoneModel: "X", totalPrice: 50000, phoneValue: 50000, downPayment: 0, monthlyPayment: 0, durationMonths: 0, status: "ACTIVE", staffId: staff.id, createdAt: day };
    const id = `${Date.now()}${Math.random()}`;
    await db.installmentSale.create({ data: { ...base, ref: `T1-${id}`, phoneCost: 45000, commission: 1000 } });
    await db.installmentSale.create({ data: { ...base, ref: `T2-${id}` } });
    await db.installmentSale.create({ data: { ...base, ref: `T3-${id}`, phoneCost: 1, status: "CANCELLED" } });
    const s = await backOfficeSummary(from, to);
    expect(s.repair).toMatchObject({ sales: 4500, profit: 2500, count: 1 });
    expect(s.installment).toMatchObject({ sales: 100000, profit: 6000, count: 2 });
    expect(s.installment.needCost.map((x) => x.ref)).toEqual([`T2-${id}`]);
    expect(s.totalProfit).toBe(8500);
    expect(installmentProfit({ phoneValue: null, totalPrice: 100, phoneCost: null, commission: 5 })).toBeNull();
  });

  it("a discount on the bill lowers the profit", async () => {
    const staff = await makeStaff("SUPER_ADMIN");
    const v = await makeVariant({ stock: 2, price: 5000, phone: false, cost: 3000 });
    await createPosSale({ items: [{ variantId: v.id, qty: 1 }], method: "CASH", discount: 500 }, staff);
    const f = await financeReport({ from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000), item: v.sku });
    expect(f.summary).toMatchObject({ revenue: 4500, profit: 1500 });
  });
});

describe("Installment choices", () => {
  const cfg = { ...SETTING_DEFAULTS.installmentCalc, partnerName: "Palmpay" };
  const listing = (plans: object[], regularPrice = 64999) => ({ plans: JSON.stringify(plans), regularPrice, downPayment: 0, durationMonths: 0, installmentTotal: 0 });

  it("offers 20–50% and 3, 6, 9 months, matching the finance company's own app", () => {
    const plans = customerPlans(listing([]), cfg);
    expect(plans).toHaveLength(12);
    expect([...new Set(plans.map((p) => p.down))]).toEqual([13000, 19500, 26000, 32500]);
    expect(plans.find((p) => p.down === 13000 && p.months === 9)?.monthly).toBe(8898);
    expect(downPercent(13000, 64999)).toBe(20);
  });

  it("a typed plan wins, and phones of other companies keep only their typed plans", () => {
    const plans = customerPlans(listing([{ partner: "Palmpay", down: 33000, months: 9, monthly: 13000 }], 109999), cfg);
    expect(plans).toHaveLength(12);
    expect(plans.filter((p) => p.down === 33000 && p.months === 9)).toEqual([{ partner: "Palmpay", down: 33000, months: 9, monthly: 13000 }]);
    expect(customerPlans(listing([{ partner: "Qisstpay", down: 10000, months: 6, monthly: 9000 }]), cfg)).toHaveLength(1);
  });
});

describe("Password reset requests in admin", () => {
  it("shows a waiting code that works, then wipes it and logs the reset", async () => {
    const c = await makeCustomer();
    await db.customer.update({ where: { id: c.id }, data: { passwordHash: await bcrypt.hash("oldpassword", 4) } });
    await requestReset(c.phone);
    await requestReset(c.phone); // a newer code replaces the first
    const mine = async () => (await listResets()).filter((r) => r.customer.id === c.id);
    const [row, ...rest] = await mine();
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({ status: "WAITING", code: expect.stringMatching(/^\d{6}$/) });
    const saved = await db.passwordReset.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved.codeEnc).not.toContain(row.code!);
    expect(await completeReset(c.phone, row.code!, "newpassword1")).toBe(c.id);
    expect((await mine())[0]).toMatchObject({ status: "USED", code: null });
    expect((await db.passwordReset.findUniqueOrThrow({ where: { id: row.id } })).codeEnc).toBeNull();
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "CUSTOMER_PASSWORD_RESET", entityId: c.id } });
    expect(JSON.stringify(log)).not.toContain(row.code!);
  });
});

describe("Customer Database", () => {
  it("keeps one record per mobile, however the number is typed", async () => {
    const tail = String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
    const [a, b] = await db.$transaction(async (tx) => [await customerForPhone(tx, "Seller", `0301 ${tail}`), await customerForPhone(tx, "Same person", `+92301${tail}`)]);
    expect(a!.id).toBe(b!.id);
    expect(await db.$transaction((tx) => customerForPhone(tx, "No mobile", "12345"))).toBeNull();
  });

  it("an online repair joins the database once staff receive it", async () => {
    const staff = await makeStaff();
    const r = await makeRepair();
    const phone = `0302${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
    await db.repairRequest.update({ where: { id: r.id }, data: { phone } });
    await changeRepairStatus(r.id, "RECEIVED", staff.id);
    const after = await db.repairRequest.findUniqueOrThrow({ where: { id: r.id }, include: { customer: true } });
    expect(after.customer?.phone).toBe(phone);
  });
});
