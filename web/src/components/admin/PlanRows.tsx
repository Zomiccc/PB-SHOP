"use client";

import { useId, useState } from "react";
import type { ManualPlan } from "@/lib/installment-plans";

type Row = { partner: string; down: string; months: string; monthly: string };
const blank = (partner = ""): Row => ({ partner, down: "", months: "", monthly: "" });

/**
 * Admin → Installments (Dec 2026): the phone's plans typed by hand — one row per plan, for each finance company:
 * down payment, number of months and the monthly amount. Saved as JSON in the hidden "plans" field.
 */
export function PlanRows({ initial, partners }: { initial: ManualPlan[]; partners: string[] }) {
  const listId = useId();
  const [rows, setRows] = useState<Row[]>(initial.length ? initial.map((p) => ({ partner: p.partner, down: String(p.down), months: String(p.months), monthly: String(p.monthly) })) : [blank(partners[0])]);
  const set = (i: number, k: keyof Row, v: string) => setRows((r) => r.map((row, j) => (j === i ? { ...row, [k]: v } : row)));
  const json = JSON.stringify(rows.filter((r) => r.partner.trim() || r.monthly).map((r) => ({ partner: r.partner.trim(), down: r.down, months: r.months, monthly: r.monthly })));
  const total = (r: Row) => (Number(r.down) || 0) + (Number(r.months) || 0) * (Number(r.monthly) || 0);

  return (
    <fieldset className="rounded-xl bg-white/5 p-3">
      <legend className="label px-1">Plans for this phone — typed by hand, per finance company</legend>
      <input type="hidden" name="plans" value={json} />
      <datalist id={listId}>{partners.map((p) => <option key={p} value={p} />)}</datalist>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <th className="py-1.5 pr-2">Finance company</th>
              <th className="py-1.5 pr-2">Down payment (Rs)</th>
              <th className="py-1.5 pr-2">Months</th>
              <th className="py-1.5 pr-2">Monthly (Rs)</th>
              <th className="py-1.5 pr-2 text-right">Total</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-white/10">
                <td className="py-1.5 pr-2"><input list={listId} value={r.partner} onChange={(e) => set(i, "partner", e.target.value)} placeholder="e.g. Palm, Qisstpay" aria-label="Finance company" className="field !py-2" /></td>
                <td className="py-1.5 pr-2"><input value={r.down} onChange={(e) => set(i, "down", e.target.value)} type="number" inputMode="numeric" min={0} aria-label="Down payment" className="field !py-2" /></td>
                <td className="py-1.5 pr-2"><input value={r.months} onChange={(e) => set(i, "months", e.target.value)} type="number" inputMode="numeric" min={1} max={60} aria-label="Months" className="field !w-20 !py-2" /></td>
                <td className="py-1.5 pr-2"><input value={r.monthly} onChange={(e) => set(i, "monthly", e.target.value)} type="number" inputMode="numeric" min={1} aria-label="Monthly amount" className="field !py-2" /></td>
                <td className="py-1.5 pr-2 text-right font-mono text-xs text-muted">{total(r) ? `Rs ${total(r).toLocaleString("en-PK")}` : "—"}</td>
                <td className="py-1.5 text-right">
                  <button type="button" onClick={() => setRows((x) => (x.length > 1 ? x.filter((_, j) => j !== i) : [blank()]))} aria-label="Remove plan" className="rounded-full px-2 text-lg text-muted hover:text-red">×</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => setRows((x) => [...x, { ...blank(x[x.length - 1]?.partner ?? ""), down: x[x.length - 1]?.down ?? "" }])} className="btn btn-ghost !py-1.5 !text-xs">+ Add plan</button>
        <button type="button" onClick={() => setRows((x) => [...x, blank()])} className="btn btn-ghost !py-1.5 !text-xs">+ Another company</button>
      </div>
      <p className="mt-2 text-xs text-muted">The website shows these amounts exactly as typed. For the main finance company, any down payment or number of months you leave out is worked out from Settings → Installments.</p>
    </fieldset>
  );
}
