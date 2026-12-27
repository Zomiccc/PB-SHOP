"use client";

import { useMemo, useState } from "react";
import { cn, pkr } from "@/lib/format";
import { downPercent, headlineManual, type ManualPlan } from "@/lib/installment-plans";

/**
 * The customer builds their own plan (27 Dec 2026), in the simple order of the finance company's app: select the
 * down payment (% and Rs), then the payment term — the monthly amount and totals change at once.
 */
export function ManualPlanChooser({ plans, cashPrice, model }: { plans: ManualPlan[]; cashPrice: number; model: string }) {
  const partners = useMemo(() => [...new Set(plans.map((p) => p.partner))], [plans]);
  const start = headlineManual(plans);
  const [partner, setPartner] = useState(start?.partner ?? partners[0]);
  const ofPartner = plans.filter((p) => p.partner === partner);
  const downs = [...new Set(ofPartner.map((p) => p.down))].sort((a, b) => a - b);
  const [downPick, setDown] = useState<number | null>(start?.partner === partner ? start.down : null);
  const down = downPick != null && downs.includes(downPick) ? downPick : downs[0];
  const rows = ofPartner.filter((p) => p.down === down).sort((a, b) => a.months - b.months);
  const [monthsPick, setMonths] = useState<number | null>(start?.months ?? null);
  const chosen = rows.find((r) => r.months === monthsPick) ?? rows[rows.length - 1];

  if (!plans.length) return <p className="rounded-2xl bg-card p-5 text-sm text-muted ring-1 ring-white/10">Ask us in store for this phone&apos;s plans.</p>;

  const option = (on: boolean) => cn("min-h-12 rounded-xl px-3 py-3 text-center text-sm ring-1 transition", on ? "bg-gold/15 font-semibold text-gold ring-2 ring-gold" : "bg-white/5 ring-white/10 hover:ring-gold/60");

  return (
    <div className="rounded-[var(--radius-card)] bg-card p-5 ring-1 ring-white/10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-lg font-semibold">{model}</p>
        <p className="font-semibold text-gold">{pkr(cashPrice)}</p>
      </div>

      {partners.length > 1 && (
        <fieldset className="mt-5">
          <legend className="text-sm font-semibold">Select finance company</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {partners.map((p) => <button key={p} type="button" onClick={() => setPartner(p)} aria-pressed={p === partner} className={option(p === partner)}>{p}</button>)}
          </div>
        </fieldset>
      )}

      <fieldset className="mt-5">
        <legend className="text-sm font-semibold">Select down payment</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {downs.map((d) => (
            <button key={d} type="button" onClick={() => setDown(d)} aria-pressed={d === down} className={option(d === down)}>
              {d ? `${downPercent(d, cashPrice)}% / ${pkr(d)}` : "No down payment"}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-5">
        <legend className="text-sm font-semibold">Select payment term</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {rows.map((r) => <button key={r.months} type="button" onClick={() => setMonths(r.months)} aria-pressed={r === chosen} className={option(r === chosen)}>{r.months} months</button>)}
        </div>
      </fieldset>

      {chosen && (
        <dl className="mt-5 space-y-3 border-t border-white/10 pt-4 text-sm" aria-live="polite">
          <Row k="Pay today (in store)" v={pkr(chosen.down)} />
          <Row k="Pay in installments" v={pkr(chosen.monthly * chosen.months)} />
          <div className="rounded-xl bg-gold/10 px-4 py-3 ring-1 ring-gold/30">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-white/70">Monthly payment</dt>
              <dd className="text-2xl font-bold text-gold">{pkr(chosen.monthly)}</dd>
            </div>
            <div className="mt-1 flex justify-between gap-3 text-xs text-white/60"><dt>Payment term</dt><dd>{chosen.months} months{partners.length === 1 ? ` · ${chosen.partner}` : ""}</dd></div>
          </div>
          <Row k="Total" v={pkr(chosen.down + chosen.monthly * chosen.months)} strong />
        </dl>
      )}
      <a href="#book" className="btn btn-gold mt-5 w-full justify-center !py-3 !text-sm">Book a visit for this plan</a>
      <p className="mt-3 text-xs text-white/55">The final plan is confirmed in store by the finance company after checking your CNIC.</p>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-white/60">{k}</dt>
      <dd className={strong ? "text-base font-bold" : "font-semibold"}>{v}</dd>
    </div>
  );
}
