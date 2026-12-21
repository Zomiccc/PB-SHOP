import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { pkr } from "@/lib/format";
import { like } from "@/lib/search";
import { refundFor } from "@/lib/returns";
import { requireStaffPage } from "@/lib/staff";
import { Field, PageTitle, Panel, dt } from "@/components/admin/Primitives";
import { ActionForm, Submit } from "@/components/admin/ui";
import { DeskTabs } from "@/components/admin/DeskTabs";
import { returnProductAction } from "../../../_actions/operations";

export const metadata = { title: "Return product" };

const TABS = [
  { href: "/admin/pos", label: "Sell" },
  { href: "/admin/pos/returns", label: "Return product" },
];

/**
 * POS → Return product (Dec 2026). Find the sale by bill number, the customer's mobile or name, or the item (name, SKU,
 * IMEI); tick how many of each item come back; the stock, refund, PB Points and reports update automatically.
 */
export default async function ReturnsPage(props: PageProps<"/admin/pos/returns">) {
  await requireStaffPage();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const picked = typeof sp.order === "string" ? sp.order : "";
  const digits = q.replace(/\D/g, "");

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
  const [sales, order] = await Promise.all([
    db.order.findMany({ where, orderBy: { createdAt: "desc" }, take: q ? 30 : 12, include: { items: { select: { name: true, qty: true, returnedQty: true } } } }),
    picked ? db.order.findUnique({ where: { id: picked }, include: { items: true, customer: { select: { passportNo: true } } } }) : null,
  ]);

  return (
    <>
      <DeskTabs tabs={TABS} active={1} />
      <PageTitle title="Return product" sub="Find the sale, choose what comes back, and give the refund. Stock, reports and PB Points update automatically; every return is in the audit log." />
      <div className="grid gap-6 xl:grid-cols-[1fr_1.2fr]">
        <Panel title="1. Find the sale">
          <form className="mb-4 flex gap-2">
            <input name="q" defaultValue={q} autoFocus placeholder="Bill no., mobile, name, item, SKU or IMEI" aria-label="Search sales" className="field" />
            <button className="btn btn-gold !py-2 !text-sm">Search</button>
          </form>
          {sales.length === 0 ? (
            <p className="text-sm text-muted">{q ? "No paid sale matches. Check the bill number or the customer's mobile." : "No paid sales yet."}</p>
          ) : (
            <ul className="divide-y divide-ink/5">
              {!q && <li className="pb-2 text-xs text-muted">Latest sales — or search above.</li>}
              {sales.map((s) => (
                <li key={s.id}>
                  <Link href={`/admin/pos/returns?${new URLSearchParams({ ...(q ? { q } : {}), order: s.id })}`} className={`block rounded-lg px-2 py-2.5 text-sm hover:bg-white/5 ${s.id === picked ? "bg-gold/10 ring-1 ring-gold/40" : ""}`}>
                    <span className="flex justify-between gap-3"><b className="font-mono">{s.number}</b><b>{pkr(s.total - s.refundedTotal)}</b></span>
                    <span className="block text-xs text-muted">{dt(s.createdAt)} · {s.customerName} · {s.customerPhone}</span>
                    <span className="block truncate text-xs text-muted">{s.items.map((i) => `${i.qty - i.returnedQty}/${i.qty} × ${i.name}`).join(", ")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="2. What comes back">
          {!order ? (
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
