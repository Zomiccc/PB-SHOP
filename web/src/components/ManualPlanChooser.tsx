"use client";

import { useMemo, useState } from "react";
import { cn, pkr } from "@/lib/format";
import { headlineManual, type ManualPlan } from "@/lib/installment-plans";

/**
 * The owner's own plans for one phone (Dec 2026): pick the finance company, then the down payment, and see every
 * number of months with its monthly amount — exactly as typed in Admin → Installments, nothing worked out.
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

  return (
    <div className="rounded-[var(--radius-card)] bg-card p-5 ring-1 ring-white/10">
      <p className="text-xs uppercase tracking-wider text-muted">Plans for</p>
      <p className="text-lg font-semibold">{model}</p>

      {partners.length > 1 && (
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold">Finance company</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {partners.map((p) => (
              <button key={p} type="button" onClick={() => setPartner(p)} aria-pressed={p === partner} className={cn("rounded-full px-4 py-2 text-sm ring-1 transition", p === partner ? "bg-gold font-semibold text-[#120d02] ring-gold" : "ring-white/15 hover:ring-gold/60")}>
                {p}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className="mt-4">
        <legend className="text-sm font-semibold">Down payment{partners.length === 1 ? ` (${partner})` : ""}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {downs.map((d) => (
            <button key={d} type="button" onClick={() => setDown(d)} aria-pressed={d === down} className={cn("rounded-full px-4 py-2 text-sm ring-1 transition", d === down ? "bg-gold font-semibold text-[#120d02] ring-gold" : "ring-white/15 hover:ring-gold/60")}>
              {d ? pkr(d) : "No down payment"}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="text-sm font-semibold">Months</legend>
        <ul className="mt-2 grid gap-2 sm:grid-cols-2">
          {rows.map((r) => (
            <li key={r.months}>
              <button type="button" onClick={() => setMonths(r.months)} aria-pressed={r === chosen} className={cn("flex w-full items-center justify-between rounded-xl px-4 py-3 text-left ring-1 transition", r === chosen ? "bg-gold/15 ring-2 ring-gold" : "ring-white/10 hover:ring-gold/60")}>
                <span className="text-sm">{r.months} months</span>
                <span><b className="text-gold">{pkr(r.monthly)}</b><span className="text-xs text-white/60">/month</span></span>
              </button>
            </li>
          ))}
        </ul>
      </fieldset>

      {chosen && (
        <dl className="mt-5 space-y-2 border-t border-white/10 pt-4 text-sm">
          <Row k="Pay today (in store)" v={chosen.down ? pkr(chosen.down) : "Rs 0"} />
          <Row k="Then" v={`${pkr(chosen.monthly)} × ${chosen.months} months`} strong />
          <Row k="Total on this plan" v={pkr(chosen.down + chosen.monthly * chosen.months)} />
          <Row k="Cash price" v={pkr(cashPrice)} />
        </dl>
      )}
      <a href="#book" className="btn btn-gold mt-5 w-full justify-center !py-3 !text-sm">Book a visit for this plan</a>
      <p className="mt-3 text-xs text-white/55">Plans are set by the finance company and confirmed in store after checking your CNIC.</p>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-white/60">{k}</dt>
      <dd className={strong ? "font-bold text-gold" : "font-semibold"}>{v}</dd>
    </div>
  );
}
