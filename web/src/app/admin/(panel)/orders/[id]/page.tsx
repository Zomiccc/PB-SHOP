import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaffPage } from "@/lib/staff";
import { pkr } from "@/lib/format";
import { Badge, Field, PageTitle, Panel, dt, statusTone } from "@/components/admin/Primitives";
import { ActionForm, Submit } from "@/components/admin/ui";
import { NotesList } from "@/components/admin/NotesList";
import { confirmPaymentAction, rejectPaymentAction } from "../../../_actions/payments";
import { addNoteAction, cancelOrReturnAction, givePointsForOrderAction, markPaidAction, setFulfilmentAction } from "../../../_actions/operations";

export const metadata = { title: "Order" };

export default async function OrderPage(props: PageProps<"/admin/orders/[id]">) {
  const { id } = await props.params;
  const isOwner = (await requireStaffPage()).role === "SUPER_ADMIN";
  const o = await db.order.findUnique({
    where: { id },
    include: {
      items: { include: { variant: true } },
      payments: { orderBy: { createdAt: "desc" } },
      notes: { orderBy: { createdAt: "desc" }, include: { author: true } },
      attachments: { orderBy: { createdAt: "asc" }, select: { id: true, fileName: true, mimeType: true, kind: true } },
      movements: { orderBy: { createdAt: "asc" }, include: { staff: true, variant: true } },
      loyaltyTx: true,
      customer: true,
      staff: true,
    },
  });
  if (!o) notFound();
  const closed = ["CANCELLED", "RETURNED"].includes(o.fulfilmentStatus);
  const designs = o.attachments.filter((a) => a.kind !== "PAYMENT_PROOF");
  const receipt = o.attachments.filter((a) => a.kind === "PAYMENT_PROOF").at(-1);
  const lastPayment = o.payments[0];
  const audit = await db.auditLog.findMany({ where: { entityType: "ORDER", entityId: o.id }, orderBy: { createdAt: "asc" }, include: { staff: true } });

  return (
    <>
      <PageTitle title={`Order ${o.number}`} sub={`${o.channel === "POS" ? "In-store sale" : "Online order"} · ${dt(o.createdAt)}${o.staff ? ` · by ${o.staff.name}` : ""}`}>
        <Link href={`/admin/orders/${o.id}/receipt`} target="_blank" className="btn btn-ghost !py-2.5 !text-sm text-ink"><span>Print receipt</span></Link>
        <Link href="/admin/orders" className="text-sm text-blue">← Orders</Link>
      </PageTitle>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Panel title="Items">
            <ul className="divide-y divide-ink/5 text-sm">
              {o.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-4 py-2.5">
                  <span>{i.qty} × {i.name} <span className="font-mono text-xs text-muted">{i.sku}</span>{i.returnedQty > 0 && <span className="ml-2 rounded-full bg-red/15 px-2 py-0.5 text-xs text-red">{i.returnedQty} returned</span>}</span>
                  <b>{pkr(i.unitPrice * i.qty)}</b>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-ink/10 pt-3 text-sm">
              <div className="flex justify-between text-muted"><dt>Subtotal</dt><dd>{pkr(o.subtotal)}</dd></div>
              {o.discount > 0 && <div className="flex justify-between text-muted"><dt>Discount</dt><dd>−{pkr(o.discount)}</dd></div>}
              <div className="flex justify-between text-muted"><dt>Delivery</dt><dd>{o.shippingFee ? pkr(o.shippingFee) : "Free"}</dd></div>
              <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{pkr(o.total)}</dd></div>
              {o.refundedTotal > 0 && <div className="flex justify-between text-red"><dt>Refunded for returns</dt><dd>−{pkr(o.refundedTotal)}</dd></div>}
            </dl>
          </Panel>

          {designs.length > 0 && (
            <Panel title="Customer's own skin design">
              <p className="mb-3 text-sm text-muted">Uploaded by the customer on the Custom Skins page — print this for their skin.</p>
              <div className="flex flex-wrap gap-3">
                {designs.map((a) => (
                  <a key={a.id} href={`/api/files/${a.id}`} target="_blank" rel="noreferrer" className="block w-32 overflow-hidden rounded-xl ring-1 ring-white/10 hover:ring-gold/60">
                    {/* eslint-disable-next-line @next/next/no-img-element -- permission-checked private file */}
                    <img src={`/api/files/${a.id}`} alt={a.fileName} className="aspect-[3/5] w-full object-cover" />
                    <span className="block truncate px-2 py-1 text-xs text-blue">Open / download</span>
                  </a>
                ))}
              </div>
            </Panel>
          )}

          <Panel title="Payments (§3)">
            {o.payments.map((p) => (
              <div key={p.id} className="grid gap-2 rounded-xl bg-cream p-3 text-sm sm:grid-cols-4">
                <div><span className="label !mb-0">Provider</span>{p.provider}</div>
                <div><span className="label !mb-0">Method</span>{p.method ?? "—"}</div>
                <div><span className="label !mb-0">Status</span><Badge tone={statusTone(p.status)}>{p.status}</Badge></div>
                <div><span className="label !mb-0">Txn reference</span><span className="font-mono text-xs">{p.providerRef ?? "—"}</span></div>
                <div className="sm:col-span-4 text-xs text-muted">Amount {pkr(p.amount)} · created {dt(p.createdAt)}{p.verifiedAt ? ` · verified ${dt(p.verifiedAt)}` : ""}</div>
              </div>
            ))}
          </Panel>

          <Panel title="Sale notes">
            <ActionForm action={addNoteAction} resetOnSuccess className="mb-4 space-y-2">
              <input type="hidden" name="kind" value="SALE" />
              <input type="hidden" name="orderId" value={o.id} />
              {o.customerId && <input type="hidden" name="customerId" value={o.customerId} />}
              <textarea name="body" rows={2} placeholder="What was sold, special instructions, anything the team should know…" className="field" />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="important" className="h-4 w-4" /> Important</label>
                <Submit>Add note</Submit>
              </div>
            </ActionForm>
            <NotesList notes={o.notes} />
          </Panel>

          <Panel title="History">
            <ul className="space-y-2 text-sm">
              {o.movements.map((m) => (
                <li key={m.id} className="flex gap-3"><span className="w-36 shrink-0 text-xs text-muted">{dt(m.createdAt)}</span><span>Stock {m.type.toLowerCase()} {m.qtyChange > 0 ? "+" : ""}{m.qtyChange} · {m.variant.sku} → {m.qtyAfter} · {m.staff?.name ?? "system"}</span></li>
              ))}
              {audit.map((a) => (
                <li key={a.id} className="flex gap-3"><span className="w-36 shrink-0 text-xs text-muted">{dt(a.createdAt)}</span><span>{a.action.replaceAll("_", " ").toLowerCase()} · {a.staff?.name ?? "system"}</span></li>
              ))}
            </ul>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Status">
            <div className="mb-4 flex flex-wrap gap-2">
              <Badge tone={statusTone(o.paymentStatus)}>Payment: {o.paymentStatus.replace("_", " ")}</Badge>
              <Badge tone={statusTone(o.fulfilmentStatus)}>Fulfilment: {o.fulfilmentStatus.replace("_", " ")}</Badge>
            </div>
            {/* Follow-up (25 Nov): confirm or reject the payment right here, then deliver. */}
            {!closed && o.paymentStatus === "UNDER_REVIEW" && (
              <div className="mb-4 space-y-3 rounded-xl bg-gold/10 p-3 text-sm">
                <p className="font-semibold">The customer says they paid {pkr(o.total)}{lastPayment?.provider ? ` by ${lastPayment.provider}` : ""}.</p>
                {lastPayment?.providerRef && <p className="text-muted">Transaction ID: <span className="font-mono">{lastPayment.providerRef}</span></p>}
                {receipt && (
                  <a href={`/api/files/${receipt.id}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-black/40 ring-1 ring-white/10">
                    {receipt.mimeType.startsWith("image/") && receipt.mimeType !== "image/heic" ? (
                      // eslint-disable-next-line @next/next/no-img-element -- private file served by /api/files (staff only)
                      <img src={`/api/files/${receipt.id}`} alt={`Payment receipt for ${o.number}`} className="max-h-72 w-full object-contain" />
                    ) : (
                      <span className="block p-3 text-gold">Open receipt ({receipt.fileName})</span>
                    )}
                  </a>
                )}
                <p className="text-xs text-muted">Check that {pkr(o.total)} actually arrived in the account first.</p>
                <ActionForm action={confirmPaymentAction} confirm={`Confirm that ${pkr(o.total)} for ${o.number} has been received?`}>
                  <input type="hidden" name="orderId" value={o.id} />
                  <Submit variant="gold">Payment received ✓</Submit>
                </ActionForm>
                <ActionForm action={rejectPaymentAction} confirm={`Reject this payment for ${o.number}? The customer will be asked to send it again.`} className="flex flex-wrap gap-2">
                  <input type="hidden" name="orderId" value={o.id} />
                  <input name="reason" maxLength={300} placeholder="Reason (optional) — e.g. amount not received" aria-label="Reason" className="field min-w-0 flex-1 !py-2" />
                  <Submit variant="red">Reject / not received</Submit>
                </ActionForm>
              </div>
            )}
            {!closed && o.paymentStatus === "PAID" && o.fulfilmentStatus !== "COMPLETED" && (
              <ActionForm action={setFulfilmentAction} className="mb-4 rounded-xl bg-emerald-600/10 p-3" confirm={`Mark ${o.number} as delivered? The customer is told.`}>
                <p className="mb-2 text-sm font-semibold">Paid — ready to hand over</p>
                <input type="hidden" name="orderId" value={o.id} />
                <input type="hidden" name="status" value="COMPLETED" />
                <Submit variant="gold">Mark as delivered ✓</Submit>
              </ActionForm>
            )}
            {!closed && (
              <ActionForm action={setFulfilmentAction} className="flex gap-2">
                <input type="hidden" name="orderId" value={o.id} />
                <select key={o.fulfilmentStatus} name="status" defaultValue={o.fulfilmentStatus} aria-label="Fulfilment status" className="field">
                  {["NEW", "PROCESSING", "READY", "SHIPPED", "COMPLETED", "ON_HOLD"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                </select>
                <Submit>Update</Submit>
              </ActionForm>
            )}
            {o.paymentStatus !== "PAID" && o.paymentStatus !== "UNDER_REVIEW" && !closed && (o.stockCommitted ? (
              <ActionForm action={markPaidAction} className="mt-4 space-y-2 rounded-xl bg-gold/10 p-3" confirm="Confirm payment was received?">
                <p className="text-sm font-semibold">Payment received (cash on delivery / manual)</p>
                <input type="hidden" name="orderId" value={o.id} />
                <input name="ref" placeholder="Receipt / reference (optional)" className="field" />
                <Submit variant="gold">Payment received ✓</Submit>
              </ActionForm>
            ) : o.paymentStatus === "PENDING" ? (
              <ActionForm action={confirmPaymentAction} className="mt-4 space-y-2 rounded-xl bg-gold/10 p-3" confirm={`Confirm that ${pkr(o.total)} for ${o.number} has been received?`}>
                <p className="text-sm font-semibold">Customer paid but sent no receipt?</p>
                <input type="hidden" name="orderId" value={o.id} />
                <Submit variant="gold">Payment received ✓</Submit>
              </ActionForm>
            ) : null)}
          </Panel>

          <Panel title="Customer">
            <p className="font-semibold">{o.customerName}</p>
            <p className="text-sm">{o.customerPhone}{o.customerEmail ? ` · ${o.customerEmail}` : ""}</p>
            {o.shippingAddress && <p className="mt-2 text-sm text-muted">{o.shippingAddress}, {o.city}</p>}
            <p className="mt-2 text-xs text-muted">{o.fulfilment === "PICKUP" ? "Collect in store" : o.fulfilment === "IN_STORE" ? "Sold in store" : "Home delivery"}</p>
            {o.customer && <Link href={`/admin/customers/${o.customer.id}`} className="mt-3 inline-block text-sm text-blue">Rewards ID {o.customer.passportNo} →</Link>}
            {o.loyaltyTx.length > 0 && <p className="mt-2 text-sm">Points: {o.loyaltyTx.map((t) => (t.points > 0 ? `+${t.points}` : t.points)).join(", ")}</p>}
            {o.customerId && o.paymentStatus === "PAID" && (
              <ActionForm action={givePointsForOrderAction} resetOnSuccess className="mt-4 space-y-2 rounded-xl bg-gold/10 p-3">
                <p className="text-sm font-semibold">Give PB Points for this purchase</p>
                <input type="hidden" name="orderId" value={o.id} />
                <div className="flex gap-2">
                  <input name="points" type="number" min={1} max={10000} required placeholder="Points" aria-label="Points to give" className="field !w-28" />
                  <input name="reason" placeholder="Reason (optional)" aria-label="Reason" className="field" />
                  <Submit variant="gold">Give</Submit>
                </div>
                <p className="text-xs text-muted">Added on top of any points already given; expires in six months. Recorded in the audit log.</p>
              </ActionForm>
            )}
            {o.socialProofLabel && <p className="mt-2 text-xs text-muted">Social-proof label: “{o.socialProofLabel}”</p>}
          </Panel>

          {!closed && (
            <Panel title={isOwner ? "Cancel, return or delete" : "Cancel or return"}>
              <ActionForm action={cancelOrReturnAction} className="space-y-3" confirm="Finalise this? Stock will be restored and points reversed.">
                <input type="hidden" name="orderId" value={o.id} />
                <Field label="Type">
                  <select name="kind" className="field">
                    <option value="RETURN">Return (item came back)</option>
                    <option value="CANCEL">Cancel (never fulfilled)</option>
                    {isOwner && <option value="DELETE">Delete sale — entered by mistake (owner)</option>}
                  </select>
                </Field>
                <Field label="Reason"><input name="reason" required className="field" /></Field>
                <Submit variant="red">Finalise</Submit>
                {o.paymentStatus === "PAID" && <Link href={`/admin/pos/returns?order=${o.id}`} className="block text-sm text-blue">Return only some items →</Link>}
                <p className="text-xs text-muted">Refund the customer through the original payment method; stock, reports and PB Points are updated automatically.{isOwner ? " To correct a sale, delete it and ring it up again at the POS — both are in the audit log." : ""}</p>
              </ActionForm>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
