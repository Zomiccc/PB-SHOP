/**
 * Website & POS changes (Dec 2026): POS → Return product, POS-only products, hand-typed installment plans per phone
 * and company, and customer Forgot password.
 */
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createPosSale } from "@/lib/pos";
import { ReturnError, refundFor, returnItems } from "@/lib/returns";
import { financeReport } from "@/lib/reports";
import { listProducts } from "@/lib/catalog";
import { headlineManual, parsePlans, plansOf } from "@/lib/installment-plans";
import { ResetError, completeReset, requestReset, staffResetCode } from "@/lib/password-reset";
import bcrypt from "bcryptjs";
import { makeCustomer, makeStaff, makeVariant } from "./helpers";

describe("POS → Return product", () => {
  it("returns part of a sale: stock back, refund shared fairly, then the whole bill once everything is back", async () => {
    const staff = await makeStaff("SUPER_ADMIN");
    const a = await makeVariant({ stock: 5, price: 2000, phone: false, cost: 1200 });
    const b = await makeVariant({ stock: 5, price: 1000, phone: false, cost: 500 });
    const sale = await createPosSale({ items: [{ variantId: a.id, qty: 2 }, { variantId: b.id, qty: 1 }], method: "CASH", discount: 500 }, staff);
    expect(sale.total).toBe(4500);
    const order = await db.order.findUniqueOrThrow({ where: { id: sale.id }, include: { items: true } });
    const lineA = order.items.find((i) => i.variantId === a.id)!;
    const lineB = order.items.find((i) => i.variantId === b.id)!;

    // 1 of the 2 units of A: Rs 2,000 × 4,500 / 5,000.
    expect(refundFor(order, 2000, 1)).toBe(1800);
    const r1 = await returnItems({ orderId: order.id, lines: [{ itemId: lineA.id, qty: 1 }], reason: "Faulty", staffId: staff.id });
    expect(r1.refund).toBe(1800);
    expect(r1.allBack).toBe(false);
    expect((await db.variant.findUniqueOrThrow({ where: { id: a.id } })).stockQty).toBe(4);
    const mid = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(mid.refundedTotal).toBe(1800);
    expect(mid.paymentStatus).toBe("PAID");

    // Can't return more than is left.
    await expect(returnItems({ orderId: order.id, lines: [{ itemId: lineA.id, qty: 2 }], reason: "Again", staffId: staff.id })).rejects.toBeInstanceOf(ReturnError);
    // A reason is needed.
    await expect(returnItems({ orderId: order.id, lines: [{ itemId: lineB.id, qty: 1 }], reason: " ", staffId: staff.id })).rejects.toBeInstanceOf(ReturnError);

    const r2 = await returnItems({ orderId: order.id, lines: [{ itemId: lineA.id, qty: 1 }, { itemId: lineB.id, qty: 1 }], reason: "Changed mind", staffId: staff.id });
    expect(r2.allBack).toBe(true);
    expect(1800 + r2.refund).toBe(4500); // never more than was paid
    const done = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(done.fulfilmentStatus).toBe("RETURNED");
    expect(done.paymentStatus).toBe("REFUNDED");
    expect((await db.variant.findUniqueOrThrow({ where: { id: b.id } })).stockQty).toBe(5);
    expect(await db.stockMovement.count({ where: { variantId: a.id, type: "RETURN" } })).toBe(2);
    expect(await db.auditLog.count({ where: { entityId: order.id, action: "PRODUCT_RETURNED" } })).toBe(2);
  });

  it("an edited refund can't be more than what's left to refund", async () => {
    const staff = await makeStaff();
    const v = await makeVariant({ stock: 3, price: 3000, phone: false });
    const sale = await createPosSale({ items: [{ variantId: v.id, qty: 1 }], method: "CASH" }, staff);
    const item = (await db.orderItem.findFirstOrThrow({ where: { orderId: sale.id } })).id;
    const r = await returnItems({ orderId: sale.id, lines: [{ itemId: item, qty: 1 }], reason: "Box opened", staffId: staff.id, refund: 2500 });
    expect(r.refund).toBe(2500);
    const v2 = await makeVariant({ stock: 3, price: 3000, phone: false });
    const sale2 = await createPosSale({ items: [{ variantId: v2.id, qty: 1 }], method: "CASH" }, staff);
    const item2 = (await db.orderItem.findFirstOrThrow({ where: { orderId: sale2.id } })).id;
    await expect(returnItems({ orderId: sale2.id, lines: [{ itemId: item2, qty: 1 }], reason: "Too much", staffId: staff.id, refund: 9000 })).rejects.toBeInstanceOf(ReturnError);
  });

  it("returned units leave the sales report", async () => {
    const staff = await makeStaff("SUPER_ADMIN");
    const v = await makeVariant({ stock: 4, price: 5000, phone: false, cost: 3000 });
    const sale = await createPosSale({ items: [{ variantId: v.id, qty: 2 }], method: "CASH" }, staff);
    const from = new Date(Date.now() - 60_000);
    const before = await financeReport({ from, to: new Date(Date.now() + 60_000), item: v.sku });
    const item = (await db.orderItem.findFirstOrThrow({ where: { orderId: sale.id } })).id;
    await returnItems({ orderId: sale.id, lines: [{ itemId: item, qty: 1 }], reason: "Faulty", staffId: staff.id });
    const after = await financeReport({ from, to: new Date(Date.now() + 60_000), item: v.sku });
    expect(before.summary.revenue - after.summary.revenue).toBe(5000);
  });
});

describe("POS-only products", () => {
  it("stay out of the website catalogue", async () => {
    const v = await makeVariant({ stock: 2, price: 999, phone: false });
    const p = await db.product.update({ where: { id: v.productId }, data: { posOnly: true } });
    const list = await listProducts({ type: "ACCESSORY" });
    expect(list.some((x) => x.id === p.id)).toBe(false);
    await db.product.update({ where: { id: p.id }, data: { posOnly: false } });
    expect((await listProducts({ type: "ACCESSORY" })).some((x) => x.id === p.id)).toBe(true);
  });
});

describe("Installment plans typed by hand", () => {
  it("keeps only complete rows and starts from the lowest down payment", () => {
    const plans = parsePlans(JSON.stringify([
      { partner: "Palm", down: "15,000", months: 6, monthly: 9500 },
      { partner: "Palm", down: 15000, months: 12, monthly: 5200 },
      { partner: "Qisstpay", down: 10000, months: 9, monthly: 7000 },
      { partner: "", down: 1, months: 3, monthly: 100 },
      { partner: "Bad", down: 0, months: 99, monthly: 100 },
    ]));
    expect(plans).toHaveLength(3);
    expect(headlineManual(plans)).toEqual({ partner: "Qisstpay", down: 10000, months: 9, monthly: 7000 });
  });

  it("older listings show their one saved plan", () => {
    expect(plansOf({ plans: "[]", downPayment: 10000, durationMonths: 9, installmentTotal: 64000 }, "Palm")).toEqual([{ partner: "Palm", down: 10000, months: 9, monthly: 6000 }]);
  });
});

describe("Customer Forgot password", () => {
  it("a counter code changes the password once; wrong codes are counted", async () => {
    const staff = await makeStaff();
    const c = await makeCustomer();
    await db.customer.update({ where: { id: c.id }, data: { passwordHash: await bcrypt.hash("oldpassword", 4) } });
    const code = await staffResetCode(c.id, staff.id);
    expect(code).toMatch(/^\d{6}$/);
    const wrong = code === "000000" ? "111111" : "000000";
    await expect(completeReset(c.phone, wrong, "newpassword1")).rejects.toBeInstanceOf(ResetError);
    expect(await completeReset(c.phone, code, "newpassword1")).toBe(c.id);
    const after = await db.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(await bcrypt.compare("newpassword1", after.passwordHash!)).toBe(true);
    // One use only.
    await expect(completeReset(c.phone, code, "another-one")).rejects.toBeInstanceOf(ResetError);
  });

  it("asking for a code says nothing about unknown numbers, and stores only a hash", async () => {
    await expect(requestReset("03009999999")).resolves.toBeUndefined();
    const c = await makeCustomer();
    await db.customer.update({ where: { id: c.id }, data: { passwordHash: await bcrypt.hash("x-password", 4) } });
    await requestReset(c.phone);
    const r = await db.passwordReset.findFirstOrThrow({ where: { customerId: c.id } });
    expect(r.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("five wrong tries lock the code", async () => {
    const staff = await makeStaff();
    const c = await makeCustomer();
    await db.customer.update({ where: { id: c.id }, data: { passwordHash: await bcrypt.hash("oldpassword", 4) } });
    const code = await staffResetCode(c.id, staff.id);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await expect(completeReset(c.phone, wrong, "newpassword1")).rejects.toBeInstanceOf(ResetError);
    await expect(completeReset(c.phone, code, "newpassword1")).rejects.toBeInstanceOf(ResetError);
  });
});
