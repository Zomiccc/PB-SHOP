/** Pure helpers for the owner's hand-typed installment plans — safe to use in the browser. */

/** Monthly payment after the down payment, rounded up to the rupee (older single-plan listings). */
const legacyMonthly = (l: { installmentTotal: number; downPayment: number; durationMonths: number }) =>
  l.durationMonths > 0 ? Math.ceil(Math.max(0, l.installmentTotal - l.downPayment) / l.durationMonths) : 0;

/**
 * Manual installment plans (Dec 2026): for each phone the owner types every plan the finance companies give —
 * company, down payment, number of months and the monthly amount. No formulas or markups are applied.
 */
export type ManualPlan = { partner: string; down: number; months: number; monthly: number };

const whole = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[,\s]/g, "")));

/** Clean list of plans from JSON (bad rows dropped), sorted by company, then down payment, then months. */
export function parsePlans(json: string | null | undefined): ManualPlan[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>) : {}))
    .map((r) => ({ partner: String(r.partner ?? "").trim().slice(0, 40), down: Math.round(whole(r.down)), months: Math.round(whole(r.months)), monthly: Math.round(whole(r.monthly)) }))
    .filter((p) => p.partner && Number.isFinite(p.down) && p.down >= 0 && Number.isInteger(p.months) && p.months >= 1 && p.months <= 60 && Number.isFinite(p.monthly) && p.monthly > 0)
    .slice(0, 60)
    .sort((a, b) => a.partner.localeCompare(b.partner) || a.down - b.down || a.months - b.months);
}

/** The phone's plans: the owner's table, or (older listings) the one plan saved before Dec 2026. */
export function plansOf(l: { plans?: string | null; downPayment: number; durationMonths: number; installmentTotal: number }, partnerName = "Installments"): ManualPlan[] {
  const own = parsePlans(l.plans);
  if (own.length) return own;
  return l.durationMonths > 0 && l.installmentTotal > 0 ? [{ partner: partnerName, down: l.downPayment, months: l.durationMonths, monthly: legacyMonthly(l) }] : [];
}

/** What the plan cards show: the lowest monthly amount (ties: the smaller down payment). */
export function headlineManual(plans: ManualPlan[]) {
  return [...plans].sort((a, b) => a.monthly - b.monthly || a.down - b.down)[0] ?? null;
}

