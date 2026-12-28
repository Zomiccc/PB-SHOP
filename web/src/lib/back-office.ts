import { db } from "./db";
import { financeReport } from "./reports";
import { repairCharge, repairProfit, repairSalesWhere } from "./repair-sales";

/** Profit on one installment sale: phone price − what the phone cost + the finance company's commission. Null until the cost is known. */
export const installmentProfit = (s: { phoneValue: number | null; totalPrice: number; phoneCost: number | null; commission: number | null }) =>
  s.phoneCost == null ? null : (s.phoneValue ?? s.totalPrice) - s.phoneCost + (s.commission ?? 0);

/** Sales and profit of the whole shop for a period: shop sales + repairs + installment phones (27 Dec 2026). */
export async function backOfficeSummary(from: Date, to: Date) {
  const when = { gte: from, lte: to };
  const [finance, orders, repairs, installments] = await Promise.all([
    financeReport({ from, to }),
    db.order.findMany({ where: { createdAt: when, paymentStatus: "PAID" }, select: { total: true, refundedTotal: true, discount: true, subtotal: true, channel: true } }),
    db.repairRequest.findMany({ where: repairSalesWhere(from, to), select: { finalPrice: true, quote: true, partsCost: true, rewardDiscount: true, refundedTotal: true } }),
    db.installmentSale.findMany({ where: { createdAt: when, status: { notIn: ["CANCELLED", "RETURNED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, ref: true, phoneModel: true, customerName: true, phoneValue: true, totalPrice: true, phoneCost: true, commission: true } }),
  ]);
  const shop = { sales: orders.reduce((s, o) => s + o.total - o.refundedTotal, 0), count: orders.length, inStore: orders.filter((o) => o.channel === "POS").length, profit: finance.summary.profit, uncosted: finance.summary.uncostedLines };
  const repair = { sales: repairs.reduce((s, r) => s + repairCharge(r), 0), count: repairs.length, profit: repairs.reduce((s, r) => s + repairProfit(r), 0), noParts: repairs.filter((r) => r.partsCost == null).length };
  const profits = installments.map(installmentProfit);
  const installment = {
    sales: installments.reduce((s, i) => s + (i.phoneValue ?? i.totalPrice), 0),
    count: installments.length,
    profit: profits.reduce<number>((s, p) => s + (p ?? 0), 0),
    /** Sales still waiting for the phone's cost: left out of the profit rather than guessed. */
    needCost: installments.filter((_, i) => profits[i] == null),
  };
  return { shop, repair, installment, totalSales: shop.sales + repair.sales + installment.sales, totalProfit: shop.profit + repair.profit + installment.profit };
}
