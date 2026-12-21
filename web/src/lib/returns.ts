import { db } from "./db";
import { audit } from "./audit";
import { spendPoints, syncBalance } from "./loyalty";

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
