import { db } from "./db";
import { audit } from "./audit";
import { getSetting } from "./settings";
import { notify } from "./notify";
import { earnPoints, pointsForRepair, reverseRepairPoints, type PassportRules } from "./loyalty";
import { firstTransactionRewards } from "./passport";
import { REPAIR_STATUSES } from "./constants";
import type { Prisma } from "@prisma/client";

import { customerForPhone } from "./customers";
import { REPAIR_PAYMENT_METHODS, repairCharge } from "./repair-sales";

const VALID = new Set<string>([...REPAIR_STATUSES.map((s) => s.key), "CANCELLED"]);

type RepairRow = Prisma.RepairRequestGetPayload<object>;

/** The repair's PB Points (1 per Rs 100 of the charge) and first-visit rewards — once, on billing or completion, whichever is first. */
export async function awardRepairBenefits(tx: Prisma.TransactionClient, r: RepairRow, rules: Pick<PassportRules, "rupeesPerPoint">, staffId: string) {
  if (!r.customerId) return 0;
  const pts = pointsForRepair(r, rules);
  let given = 0;
  if (pts > 0 && !(await tx.loyaltyTransaction.findFirst({ where: { repairId: r.id, type: "EARN" } }))) {
    await earnPoints(tx, { customerId: r.customerId, points: pts, source: "REPAIR", reason: `Repair ${r.ref}`, repairId: r.id, staffId });
    given = pts;
  }
  await firstTransactionRewards(tx, r.customerId, `repair ${r.ref}`, staffId);
  return given;
}

/**
 * Sale receipt (27 Dec 2026): bills the repair, so it counts as a sale at once — in the Dashboard and the Back
 * Office — and the customer gets their PB Points, whatever stage the work is at. A repair is billed only once.
 */
export async function billRepair(repairId: string, method: string, staffId: string) {
  if (!(method in REPAIR_PAYMENT_METHODS)) throw new Error("Choose how the customer paid");
  const rules = await getSetting("passport");
  return db.$transaction(async (tx) => {
    const r = await tx.repairRequest.findUniqueOrThrow({ where: { id: repairId } });
    if (r.status === "CANCELLED") throw new Error("This repair is cancelled");
    if (r.billedAt) throw new Error(`Repair ${r.ref} already has a sale receipt`);
    if ((r.finalPrice ?? r.quote ?? 0) <= 0) throw new Error("Enter the price first — the receipt needs it");
    const customerId = r.customerId ?? (await customerForPhone(tx, r.name, r.phone))?.id ?? null;
    // Already delivered without a receipt: it stays a sale of that day.
    const billedAt = (r.status === "COMPLETED" && r.completedAt) || new Date();
    const done = await tx.repairRequest.updateMany({ where: { id: r.id, billedAt: null }, data: { billedAt, billedById: staffId, paymentMethod: method, finalPrice: r.finalPrice ?? r.quote, customerId } });
    if (!done.count) throw new Error(`Repair ${r.ref} already has a sale receipt`);
    const billed = await tx.repairRequest.findUniqueOrThrow({ where: { id: r.id } });
    const points = await awardRepairBenefits(tx, billed, rules, staffId);
    await audit({ staffId, action: "REPAIR_BILLED", entityType: "REPAIR", entityId: r.id, recordLabel: `Repair ${r.ref}`, after: { charged: repairCharge(billed), partsCost: billed.partsCost, method, points: points || undefined } }, tx);
    return billed;
  });
}

/**
 * Move a repair through New → Received → Diagnosing → Awaiting → Repairing → Ready → Completed (§8).
 * Logs history + audit, awards Phone Passport repair points on completion (once), and notifies the customer.
 */
export async function changeRepairStatus(repairId: string, to: string, staffId: string) {
  if (!VALID.has(to)) throw new Error("Unknown status");
  const rules = await getSetting("passport");
  const repair = await db.$transaction(async (tx) => {
    const r = await tx.repairRequest.findUniqueOrThrow({ where: { id: repairId } });
    if (r.status === to) return r;
    // Booked online by someone new: once staff take the repair in, they join the Customer Database.
    const customerId = r.customerId ?? (to === "CANCELLED" || to === "NEW" ? null : ((await customerForPhone(tx, r.name, r.phone))?.id ?? null));
    const updated = await tx.repairRequest.update({
      where: { id: repairId },
      data: { status: to, customerId, completedAt: to === "COMPLETED" ? new Date() : to === r.status ? r.completedAt : null },
    });
    await tx.repairStatusChange.create({ data: { repairId, from: r.status, to, staffId } });
    await audit({ staffId, action: "REPAIR_STATUS_CHANGED", entityType: "REPAIR", entityId: repairId, recordLabel: `Repair ${r.ref}`, before: { status: r.status }, after: { status: to } }, tx);

    if (to === "COMPLETED") await awardRepairBenefits(tx, updated, rules, staffId);
    // Cancelled after completion (e.g. refunded): its points are reversed (v6 final amendment §7).
    if (to === "CANCELLED") await reverseRepairPoints(tx, repairId, `repair ${r.ref}`, staffId);
    return updated;
  });

  const label = REPAIR_STATUSES.find((s) => s.key === to)?.label ?? to;
  if (["RECEIVED", "AWAITING", "READY", "COMPLETED"].includes(to)) {
    await notify({
      to: { phone: repair.phone, email: repair.email },
      subject: `Repair ${repair.ref}: ${label}`,
      text: `PB Mobiles: your ${repair.brand} ${repair.model} (repair ${repair.ref}) is now "${label}".${to === "READY" ? " It's ready to collect." : ""}${to === "AWAITING" && repair.quote ? ` Quote: Rs ${repair.quote}. Please reply to approve.` : ""}`,
    });
  }
  return repair;
}
