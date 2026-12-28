/** Pure helpers for installment plans (typed by the owner, or worked out from the owner's settings) — safe to use in the browser. */
import { downPaymentList, quote, termList, type FinancingConfig } from "./finance";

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

/** What the plan cards show: the lowest down payment, with the smallest monthly amount it allows (client request, 28 Dec 2026). */
export function headlineManual(plans: ManualPlan[]) {
  return [...plans].sort((a, b) => a.down - b.down || a.monthly - b.monthly)[0] ?? null;
}

/** "30%" for a down payment, as customers see it. */
export const downPercent = (down: number, cashPrice: number) => (cashPrice > 0 ? Math.round((down / cashPrice) * 100) : 0);

/**
 * Every plan a customer can pick (27 Dec 2026): the owner's typed plans, plus the other down payments and months from
 * Settings → Installments for the main finance company, worked out at the owner's rate. A typed plan always
 * wins over a worked-out one. Phones sold only through other companies show just their typed plans.
 */
export function customerPlans(l: { plans?: string | null; downPayment: number; durationMonths: number; installmentTotal: number; regularPrice: number }, cfg: FinancingConfig): ManualPlan[] {
  const typed = plansOf(l, cfg.partnerName);
  const main = cfg.partnerName.trim() || "Installments";
  const isMain = (p: ManualPlan) => p.partner.toLowerCase() === main.toLowerCase();
  if (cfg.period === "WEEKLY" || l.regularPrice < cfg.minPrice || (typed.length && !typed.some(isMain))) return typed;
  const mine = typed.filter(isMain);
  const partner = mine[0]?.partner ?? main;
  const extra: ManualPlan[] = [];
  for (const pct of downPaymentList(cfg)) {
    // The owner may have typed a rounded amount for the same percentage (e.g. Rs 33,000): use theirs.
    const down = mine.find((p) => downPercent(p.down, l.regularPrice) === Math.round(pct))?.down ?? Math.round((l.regularPrice * pct) / 100);
    for (const months of termList(cfg)) {
      if (mine.some((p) => p.down === down && p.months === months)) continue;
      const monthly = quote(l.regularPrice, down, months, { ...cfg, minDownPaymentPercent: 0 }).perInstallment;
      if (monthly > 0) extra.push({ partner, down, months, monthly });
    }
  }
  return [...typed, ...extra].sort((a, b) => a.partner.localeCompare(b.partner) || a.down - b.down || a.months - b.months);
}
