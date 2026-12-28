import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { pkr } from "@/lib/format";
import { like } from "@/lib/search";
import { refundFor } from "@/lib/returns";
import { repairBilled, repairCharge, repairSaleDate } from "@/lib/repair-sales";
import { requireStaffPage } from "@/lib/staff";
import { Badge, Field, PageTitle, Panel, dt } from "@/components/admin/Primitives";
import { ActionForm, Submit } from "@/components/admin/ui";
import { DeskTabs } from "@/components/admin/DeskTabs";
import { returnInstallmentAction, returnProductAction, returnRepairAction } from "../../../_actions/operations";

export const metadata = { title: "Return product" };

const TABS = [
  { href: "/admin/pos", label: "Sell" },
  { href: "/admin/pos/returns", label: "Return product" },
];

/**
 * POS → Return product (Dec 2026). Find the sale by bill number, the customer's mobile or name, or the item (name, SKU,
 * IMEI); tick how many of each item come back; the stock, refund, PB Points and reports update automatically.
 * Since 28 Dec 2026 repairs and installment phones are found and returned here too.
 */
export default async function ReturnsPage(props: PageProps<"/admin/pos/returns">) {
  await requireStaffPage();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const picked = typeof sp.order === "string" ? sp.order : "";
  const repairId = typeof sp.repair === "string" ? sp.repair : "";
  const saleId = typeof sp.installment === "string" ? sp.installment : "";
  // Mobiles are saved as 0300…: +92 300… finds them too.
  const digits = q.replace(/\D/g, "").replace(/^92(?=3)/, "0");

  const where: Prisma.OrderWhereInput = {
    paymentStatus: "PAID",
    fulfilmentStatus: { notIn: ["CANCELLED", "RETURNED"] },
    ...(q
      ? {
          OR: [
            { number: { contains: q.toUpperCase() } },
            { customerName: like(q) },
            ...(digits.length >= 4 ? [{ customerPhone: { contains: digits } }] : []),
            { items: { some: { OR: [{ name: like(q) }, { sku: { contains: q.toUpperCase() } }, { variant: { imei: q.replace(/\s/g, "") } }] } } },
          ],
        }
      : {}),
  };
  const imei = q.replace(/\s/g, "");
  const take = q ? 30 : 12;
  const repairWhere: Prisma.RepairRequestWhereInput = {
    status: { not: "CANCELLED" },
    returnedAt: null,
    AND: [
      { OR: [{ billedAt: { not: null } }, { status: "COMPLETED" }] },
      q ? { OR: [{ ref: { contains: q.toUpperCase() } }, { name: like(q) }, { model: like(q) }, { imei }, ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] } : {},
    ],
  };
  const installmentWhere: Prisma.InstallmentSaleWhereInput = {
    status: { notIn: ["CANCELLED", "RETURNED"] },
    ...(q ? { OR: [{ ref: { contains: q.toUpperCase() } }, { customerName: like(q) }, { phoneModel: like(q) }, { imei }, ...(digits.length >= 4 ? [{ customerPhone: { contains: digits } }] : [])] } : {}),
  };
  const [orders, repairs, installments, order, repair, sale] = await Promise.all([
    db.order.findMany({ where, orderBy: { createdAt: "desc" }, take, include: { items: { select: { name: true, qty: true, returnedQty: true } } } }),
    db.repairRequest.findMany({ where: repairWhere, orderBy: { updatedAt: "desc" }, take }),
    db.installmentSale.findMany({ where: installmentWhere, orderBy: { createdAt: "desc" }, take }),
    picked ? db.order.findUnique({ where: { id: picked }, include: { items: true, customer: { select: { passportNo: true } } } }) : null,
    repairId ? db.repairRequest.findUnique({ where: { id: repairId } }) : null,
    saleId ? db.installmentSale.findUnique({ where: { id: saleId } }) : null,
  ]);
  const sales = [
    ...orders.map((s) => ({ key: "order", id: s.id, kind: "Shop", tone: "blue", ref: s.number, amount: s.total - s.refundedTotal, at: s.createdAt, name: s.customerName, phone: s.customerPhone, what: s.items.map((i) => `${i.qty - i.returnedQty}/${i.qty} × ${i.name}`).join(", ") })),
    ...repairs.filter((r) => repairCharge(r) > 0).map((r) => ({ key: "repair", id: r.id, kind: "Repair", tone: "gold", ref: r.ref, amount: repairCharge(r), at: repairSaleDate(r)!, name: r.name, phone: r.phone, what: `${r.brand} ${r.model}` })),
    ...installments.map((s) => ({ key: "installment", id: s.id, kind: "Installment", tone: "green", ref: s.ref, amount: s.phoneValue ?? s.totalPrice, at: s.createdAt, name: s.customerName, phone: s.customerPhone, what: s.phoneModel })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, take);

  return (
    <>
      <DeskTabs tabs={TABS} active={1} />
      <PageTitle title="Return product" sub="Shop sales, repairs and installment phones. Find the sale, choose what comes back, and give the refund. Stock, reports and PB Points update automatically; every return is in the audit log." />
      <div className="grid gap-6 xl:grid-cols-[1fr_1.2fr]">
        <Panel title="1. Find the sale">
          <form className="mb-4 flex gap-2">
            <input name="q" defaultValue={q} autoFocus placeholder="Bill or repair no., mobile, name, item or IMEI" aria-label="Search sales" className="field" />
            <button className="btn btn-gold !py-2 !text-sm">Search</button>
          </form>
          {sales.length === 0 ? (
            <p className="text-sm text-muted">{q ? "No paid sale matches. Check the number or the customer's mobile." : "No paid sales yet."}</p>
          ) : (
            <ul className="divide-y divide-ink/5">
              {!q && <li className="pb-2 text-xs text-muted">Latest sales — or search above.</li>}
              {sales.map((s) => (
                <li key={s.key + s.id}>
                  <Link href={`/admin/pos/returns?${new URLSearchParams({ ...(q ? { q } : {}), [s.key]: s.id })}`} className={`block rounded-lg px-2 py-2.5 text-sm hover:bg-white/5 ${[picked, repairId, saleId].includes(s.id) ? "bg-gold/10 ring-1 ring-gold/40" : ""}`}>
                    <span className="flex justify-between gap-3"><span className="flex items-center gap-2"><b className="font-mono">{s.ref}</b><Badge tone={s.tone}>{s.kind}</Badge></span><b>{pkr(s.amount)}</b></span>
                    <span className="block text-xs text-muted">{dt(s.at)} · {s.name} · {s.phone}</span>
                    <span className="block truncate text-xs text-muted">{s.what}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="2. What comes back">
          {repair ? (
            !repairSaleDate(repair) || repairCharge(repair) <= 0 ? (
              <p className="text-sm text-muted">{repair.refundedTotal > 0 ? `Repair ${repair.ref} is fully refunded: ${pkr(repair.refundedTotal)}.` : `Repair ${repair.ref} has nothing to refund.`}</p>
            ) : (
              <ActionForm action={returnRepairAction} className="space-y-4" confirm="Record this refund? Sales, profit and PB Points are updated.">
                <input type="hidden" name="repairId" value={repair.id} />
                <p className="text-sm"><Link href={`/admin/repairs/${repair.id}`} className="font-mono font-bold text-blue">{repair.ref}</Link> · {repair.brand} {repair.model} · {repair.name} {repair.phone}</p>
                <p className="rounded-xl bg-white/5 px-4 py-3 text-sm">Customer paid <b>{pkr(repairBilled(repair))}</b>{repair.refundedTotal > 0 && <> · already refunded <b>{pkr(repair.refundedTotal)}</b></>}</p>
                <Field label="Reason"><input name="reason" required placeholder="e.g. Same fault came back" className="field" /></Field>
                <Field label="Refund to customer (Rs)" hint={`Leave empty to refund everything left: ${pkr(repairCharge(repair))}.`}><input name="refund" type="number" inputMode="numeric" min={1} max={repairCharge(repair)} className="field" /></Field>
                {!!repair.partsCost && <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="partsReusable" className="mt-0.5 h-4 w-4" /><span>The parts can be used again<span className="block text-xs text-muted">Tick only if you took them back. Otherwise they stay a cost in the profit.</span></span></label>}
                <Submit variant="red">Refund repair</Submit>
              </ActionForm>
            )
          ) : sale ? (
            ["CANCELLED", "RETURNED"].includes(sale.status) ? (
              sale.status === "RETURNED" ? (
                <p className="text-sm"><b>{sale.ref} was returned{sale.returnedAt && ` on ${dt(sale.returnedAt)}`}.</b> Refund: {pkr(sale.refundedTotal)}. It no longer counts in sales or profit, and its PB Points were taken back. <b>Tell the finance company to close the plan.</b> <Link href={`/admin/installments/sales/${sale.id}`} className="text-blue">Open the sale →</Link></p>
              ) : (
                <p className="text-sm text-muted">{sale.ref} was cancelled.</p>
              )
            ) : (
              <ActionForm action={returnInstallmentAction} className="space-y-4" confirm="Record this return? The sale leaves the totals and its PB Points are taken back.">
                <input type="hidden" name="saleId" value={sale.id} />
                <p className="text-sm"><Link href={`/admin/installments/sales/${sale.id}`} className="font-mono font-bold text-blue">{sale.ref}</Link> · {sale.phoneModel} · {sale.customerName} {sale.customerPhone}</p>
                <p className="rounded-xl bg-white/5 px-4 py-3 text-sm">Phone price <b>{pkr(sale.phoneValue ?? sale.totalPrice)}</b>{sale.imei && <> · IMEI <span className="font-mono">{sale.imei}</span></>}<span className="mt-1 block text-xs text-muted">{sale.variantId ? "The phone goes back into stock." : "This sale didn't change the stock (no stock item has this IMEI), so nothing is added back. Check the count in Inventory."}</span></p>
                <Field label="Reason"><input name="reason" required placeholder="e.g. Faulty phone, plan not approved" className="field" /></Field>
                <Field label="Money you gave back (Rs)" hint="Usually the down payment. Enter 0 if the finance company refunds the customer."><input name="refund" type="number" inputMode="numeric" min={0} required defaultValue={sale.downPayment || ""} className="field" /></Field>
                <Submit variant="red">Return phone</Submit>
              </ActionForm>
            )
          ) : !order ? (
            <p className="text-sm text-muted">Pick a sale first.</p>
          ) : order.paymentStatus !== "PAID" || ["CANCELLED", "RETURNED"].includes(order.fulfilmentStatus) ? (
            <p className="text-sm text-muted">Sale {order.number} is already closed ({order.fulfilmentStatus.toLowerCase()}).</p>
          ) : (
            <ActionForm action={returnProductAction} resetOnSuccess className="space-y-4" confirm="Record this return? Stock goes back and the refund is recorded.">
              <input type="hidden" name="orderId" value={order.id} />
              <p className="text-sm">
                <Link href={`/admin/orders/${order.id}`} className="font-mono font-bold text-blue">{order.number}</Link> · {dt(order.createdAt)} · {order.customerName} {order.customerPhone}
                {order.customer && <span className="text-muted"> · Rewards {order.customer.passportNo}</span>}
              </p>
              <ul className="divide-y divide-ink/5 rounded-xl bg-white/5 px-3">
                {order.items.map((i) => {
                  const left = i.qty - i.returnedQty;
                  return (
                    <li key={i.id} className="flex items-center gap-3 py-3 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{i.name}</span>
                        <span className="block text-xs text-muted">
                          <span className="font-mono">{i.sku}</span> · sold {i.qty} at {pkr(i.unitPrice)}
                          {i.returnedQty > 0 && ` · ${i.returnedQty} already returned`} · refund {pkr(refundFor(order, i.unitPrice, 1))} each
                        </span>
                      </span>
                      {left > 0 ? (
                        <label className="flex items-center gap-2 text-xs text-muted">
                          Return
                          <select name={`qty_${i.id}`} aria-label={`How many ${i.name} come back`} defaultValue={order.items.length === 1 ? String(left) : "0"} className="field !w-20 !py-2">
                            {Array.from({ length: left + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                        </label>
                      ) : (
                        <span className="text-xs text-muted">All returned</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Field label="Reason"><input name="reason" required placeholder="e.g. Faulty charging port, customer changed mind" className="field" /></Field>
              <Field label="Refund to customer (Rs)" hint={`Leave empty to refund the items' share of what was paid. At most ${pkr(order.total - order.refundedTotal)}.`}>
                <input name="refund" type="number" inputMode="numeric" min={0} max={order.total - order.refundedTotal} className="field" />
              </Field>
              <Submit variant="red">Return &amp; refund</Submit>
            </ActionForm>
          )}
        </Panel>
      </div>
    </>
  );
}
