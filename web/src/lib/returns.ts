import { db } from "./db";
import { audit } from "./audit";
import { spendPoints, syncBalance } from "./loyalty";
import { putBackInstallmentStock, reverseInstallmentPoints } from "./installments";
import { repairBilled, repairCharge, repairSaleDate } from "./repair-sales";

/**
 * POS → Return product (Dec 2026). Staff pick a past sale, the items and how many come back; the stock goes back on the
 * shelf, the refund is worked out (each item's share of what the customer actually paid, so a bill discount is shared
 * fairly), the PB Points earned on those items are taken back, and the whole bill is marked Returned once every unit is back.
 */
export class ReturnError extends Error {}

export type ReturnLine = { itemId: string; qty: number };

/** The refund for some units of a line: their share of what the customer paid for the whole bill (rounded to the rupee). */
export function refundFor(order: { subtotal: number; total: number; shippingFee?: number | null }, unitPrice: number, qty: number) {
  const goods = order.total - (order.shippingFee ?? 0);
  const ratio = order.subtotal > 0 ? Math.min(1, Math.max(0, goods / order.subtotal)) : 1;
  return Math.round(unitPrice * qty * ratio);
}

export async function returnItems(input: { orderId: string; lines: ReturnLine[]; reason: string; staffId: string; refund?: number | null }) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new ReturnError("Give a reason for the return");
  const lines = input.lines.filter((l) => l.qty > 0);
  if (!lines.length) throw new ReturnError("Choose at least one item to return");

  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: input.orderId }, include: { items: true } });
    if (!order) throw new ReturnError("Sale not found");
    if (order.paymentStatus !== "PAID") throw new ReturnError("Only a paid sale can be returned");
    if (["CANCELLED", "RETURNED"].includes(order.fulfilmentStatus)) throw new ReturnError("This sale is already closed");

    let worked = 0;
    const back: { name: string; sku: string; qty: number }[] = [];
    for (const l of lines) {
      const item = order.items.find((i) => i.id === l.itemId);
      if (!item) throw new ReturnError("That item isn't on this bill");
      const left = item.qty - item.returnedQty;
      if (l.qty > left) throw new ReturnError(`Only ${left} × ${item.name} can still be returned`);
      await tx.orderItem.update({ where: { id: item.id }, data: { returnedQty: { increment: l.qty } } });
      // Stock back on the shelf (custom skins are made to order — nothing to put back).
      const v = await tx.variant.findUnique({ where: { id: item.variantId }, include: { product: { select: { type: true } } } });
      if (v && v.product.type !== "SKIN" && order.stockCommitted) {
        const updated = await tx.variant.update({ where: { id: v.id }, data: { stockQty: { increment: l.qty } } });
        await tx.stockMovement.create({
          data: { variantId: v.id, type: "RETURN", qtyChange: l.qty, qtyAfter: updated.stockQty, unitPrice: item.unitPrice, reference: order.number, orderId: order.id, staffId: input.staffId, reason: `Return: ${reason}` },
        });
      }
      worked += refundFor(order, item.unitPrice, l.qty);
      back.push({ name: item.name, sku: item.sku, qty: l.qty });
    }

    const stillPaid = order.total - order.refundedTotal;
    // Staff may give back less (e.g. a damaged box), never more than the customer has left on this bill.
    const refund = input.refund != null ? input.refund : worked;
    if (!Number.isInteger(refund) || refund < 0) throw new ReturnError("Enter the refund in rupees");
    if (refund > stillPaid) throw new ReturnError(`The refund can't be more than ${stillPaid.toLocaleString("en-PK")} (what's left on this bill)`);

    const allBack = order.items.every((i) => {
      const l = lines.find((x) => x.itemId === i.id);
      return i.returnedQty + (l?.qty ?? 0) >= i.qty;
    });

    // PB Points earned on this bill, taken back in proportion to the money refunded.
    let pointsBack = 0;
    if (order.customerId) {
      const earned = (await tx.loyaltyTransaction.findMany({ where: { orderId: order.id, type: "EARN" } })).reduce((s, t) => s + t.points, 0);
      const alreadyBack = -(await tx.loyaltyTransaction.findMany({ where: { orderId: order.id, type: "ADJUST", points: { lt: 0 } } })).reduce((s, t) => s + t.points, 0);
      const target = allBack ? earned : Math.round((earned * (order.refundedTotal + refund)) / Math.max(1, order.total));
      pointsBack = Math.max(0, Math.min(earned - alreadyBack, target - alreadyBack));
      if (pointsBack > 0) pointsBack = await spendPoints(tx, { customerId: order.customerId, points: pointsBack, type: "ADJUST", reason: `Return on ${order.number}`, orderId: order.id, staffId: input.staffId, allowPartial: true });
      else await syncBalance(tx, order.customerId);
    }

    await tx.order.update({
      where: { id: order.id },
      data: { refundedTotal: { increment: refund }, ...(allBack ? { fulfilmentStatus: "RETURNED", paymentStatus: "REFUNDED", stockCommitted: false } : {}) },
    });
    const list = back.map((b) => `${b.qty} × ${b.name}`).join(", ");
    await tx.note.create({ data: { kind: "SALE", body: `Returned ${list} — refund Rs ${refund.toLocaleString("en-PK")}. Reason: ${reason}`, important: true, authorId: input.staffId, orderId: order.id } });
    await audit({ staffId: input.staffId, action: "PRODUCT_RETURNED", entityType: "ORDER", entityId: order.id, recordLabel: `Return on ${order.number}`, after: { items: back, refund, pointsBack, reason, wholeBill: allBack } }, tx);
    return { number: order.number, refund, pointsBack, allBack, list };
  });
}

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;

/**
 * A repair the customer gets money back for (28 Dec 2026), in full or in part. The refund leaves the sales and the profit;
 * the parts already used stay a cost, unless staff say they can be used again. PB Points go back in proportion.
 */
export async function returnRepair(input: { repairId: string; reason: string; staffId: string; refund?: number | null; partsReusable?: boolean }) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new ReturnError("Give a reason for the return");
  return db.$transaction(async (tx) => {
    const r = await tx.repairRequest.findUnique({ where: { id: input.repairId } });
    if (!r) throw new ReturnError("Repair not found");
    if (!repairSaleDate(r)) throw new ReturnError("This repair isn't a sale yet — cancel it instead");
    const billed = repairBilled(r);
    const left = repairCharge(r);
    if (left <= 0) throw new ReturnError(`Nothing is left to refund on ${r.ref}`);
    const refund = input.refund ?? left;
    if (!Number.isInteger(refund) || refund < 1) throw new ReturnError("Enter the refund in rupees");
    if (refund > left) throw new ReturnError(`The refund can't be more than ${left.toLocaleString("en-PK")} (what's left on this repair)`);
    const total = r.refundedTotal + refund;
    const all = refund === left;
    const partsCost = input.partsReusable && r.partsCost ? 0 : r.partsCost;
    const saved = await tx.repairRequest.updateMany({ where: { id: r.id, refundedTotal: r.refundedTotal }, data: { refundedTotal: total, partsCost, ...(all ? { returnedAt: new Date() } : {}) } });
    if (!saved.count) throw new ReturnError("Someone else just changed this repair — try again");

    let pointsBack = 0;
    if (r.customerId) {
      const tx1 = await tx.loyaltyTransaction.findMany({ where: { repairId: r.id, type: { in: ["EARN", "ADJUST"] } } });
      const earned = tx1.filter((t) => t.type === "EARN").reduce((s, t) => s + t.points, 0);
      const already = -tx1.filter((t) => t.type === "ADJUST" && t.points < 0).reduce((s, t) => s + t.points, 0);
      const due = Math.max(0, Math.min(earned, all ? earned : Math.round((earned * total) / billed)) - already);
      if (due > 0) pointsBack = await spendPoints(tx, { customerId: r.customerId, points: due, type: "ADJUST", reason: `Refund on repair ${r.ref}`, repairId: r.id, staffId: input.staffId, allowPartial: true });
    }
    await tx.note.create({ data: { kind: "REPAIR", body: `Refunded ${rs(refund)}${all ? " (full amount)" : ""}. Reason: ${reason}`, important: true, authorId: input.staffId, repairId: r.id } });
    await audit({ staffId: input.staffId, action: "REPAIR_RETURNED", entityType: "REPAIR", entityId: r.id, recordLabel: `Refund on repair ${r.ref}`, before: { refunded: r.refundedTotal, partsCost: r.partsCost }, after: { refund, refunded: total, partsCost, pointsBack, reason, wholeRepair: all } }, tx);
    return { ref: r.ref, refund, pointsBack, all };
  });
}

/** An installment phone that comes back (28 Dec 2026): the whole sale leaves the totals, the phone returns to stock, its PB Points are taken back. */
export async function returnInstallment(input: { saleId: string; reason: string; staffId: string; refund: number }) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new ReturnError("Give a reason for the return");
  return db.$transaction(async (tx) => {
    const s = await tx.installmentSale.findUnique({ where: { id: input.saleId } });
    if (!s) throw new ReturnError("Installment sale not found");
    if (["CANCELLED", "RETURNED"].includes(s.status)) throw new ReturnError(`${s.ref} is already closed`);
    const most = Math.max(s.totalPrice, s.phoneValue ?? 0);
    if (!Number.isInteger(input.refund) || input.refund < 0) throw new ReturnError("Enter the money you gave back in rupees (0 if none)");
    if (input.refund > most) throw new ReturnError(`The refund can't be more than ${most.toLocaleString("en-PK")}`);
    const saved = await tx.installmentSale.updateMany({ where: { id: s.id, status: s.status }, data: { status: "RETURNED", returnedAt: new Date(), refundedTotal: input.refund } });
    if (!saved.count) throw new ReturnError("Someone else just changed this sale — try again");
    const restocked = await putBackInstallmentStock(tx, s, input.staffId, `Return: ${reason}`);
    const pointsBack = await reverseInstallmentPoints(tx, s.id, input.staffId, "Returned");
    await audit({ staffId: input.staffId, action: "INSTALLMENT_RETURNED", entityType: "INSTALLMENT", entityId: s.id, recordLabel: `Return on ${s.ref} · ${s.phoneModel}`, before: { status: s.status }, after: { refund: input.refund, pointsBack, restocked, imei: s.imei, reason } }, tx);
    return { ref: s.ref, model: s.phoneModel, refund: input.refund, pointsBack, restocked };
  });
}
