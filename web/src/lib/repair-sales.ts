import type { Prisma } from "@prisma/client";

/**
 * When a repair is a sale (27 Dec 2026): from the moment its sale receipt is made (billedAt), or — for repairs
 * delivered without a receipt — when it was completed. Cancelled repairs never count. The Dashboard and the
 * Back Office both use these helpers, so their figures always agree.
 */
export type RepairMoney = { finalPrice: number | null; quote: number | null; partsCost: number | null; rewardDiscount: number | null; refundedTotal: number };

export const REPAIR_PAYMENT_METHODS = { CASH: "Cash", CARD: "Card (terminal)", MOBILE_WALLET: "JazzCash / Easypaisa", BANK_TRANSFER: "Bank transfer" } as const;
export type RepairPaymentMethod = keyof typeof REPAIR_PAYMENT_METHODS;

/** What the customer paid at the counter: the price less any PB Rewards discount (what the receipt shows). */
export const repairBilled = (r: Omit<RepairMoney, "partsCost" | "refundedTotal">) => Math.max(0, (r.finalPrice ?? r.quote ?? 0) - (r.rewardDiscount ?? 0));
/** What the shop keeps after any refund: the figure in every total. */
export const repairCharge = (r: Omit<RepairMoney, "partsCost">) => Math.max(0, repairBilled(r) - r.refundedTotal);
export const repairProfit = (r: RepairMoney) => repairCharge(r) - (r.partsCost ?? 0);

export const repairSaleDate = (r: { status: string; billedAt: Date | null; completedAt: Date | null }) =>
  r.status === "CANCELLED" ? null : (r.billedAt ?? (r.status === "COMPLETED" ? r.completedAt : null));

/** Repairs whose sale date falls in the period. */
export function repairSalesWhere(gte: Date, lte?: Date): Prisma.RepairRequestWhereInput {
  const when = { gte, ...(lte ? { lte } : {}) };
  return { status: { not: "CANCELLED" }, OR: [{ billedAt: when }, { billedAt: null, status: "COMPLETED", completedAt: when }] };
}
