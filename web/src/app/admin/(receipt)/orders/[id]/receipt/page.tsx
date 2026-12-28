import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { pkr } from "@/lib/format";
import { BRAND } from "@/lib/constants";
import { receiptHead, type ReceiptLine } from "@/lib/receipt";
import { getSetting } from "@/lib/settings";
import { requireStaffPage } from "@/lib/staff";
import { PrintReceipt, ReceiptPaper } from "@/components/admin/Receipt";

export const metadata = { title: "Receipt" };

/** Sale receipt at the size chosen in Printer settings (58 or 80 mm). */
export default async function ReceiptPage(props: PageProps<"/admin/orders/[id]/receipt">) {
  await requireStaffPage();
  const { id } = await props.params;
  const [o, settings] = await Promise.all([
    db.order.findUnique({ where: { id }, include: { items: true, payments: { take: 1, orderBy: { createdAt: "desc" } }, staff: true, customer: true, loyaltyTx: { include: { reward: true } } } }),
    getSetting("receiptPrinter"),
  ]);
  if (!o) notFound();
  // PB Points on the bill (Nov 2026): earned on this bill, used on this bill, and the balance after it.
  const earned = o.loyaltyTx.filter((t) => t.type === "EARN" || t.type === "AWARD").reduce((s, t) => s + t.points, 0);
  const used = o.loyaltyTx.filter((t) => t.type === "REDEEM");
  const usedPts = -used.reduce((s, t) => s + t.points, 0);
  const balance = o.pointsBalance ?? o.customer?.loyaltyPoints ?? null;
  const lines: ReceiptLine[] = [
    ...receiptHead(BRAND),
    { t: "text", v: `Receipt: ${o.number}` },
    { t: "text", v: o.createdAt.toLocaleString("en-PK", { timeZone: "Asia/Karachi" }) },
    ...(o.staff ? [{ t: "text" as const, v: `Served by: ${o.staff.name}` }] : []),
    { t: "text", v: `Customer: ${o.customerName}` },
    { t: "rule" },
    ...o.items.flatMap((i): ReceiptLine[] => [
      { t: "text", v: i.name },
      { t: "row", l: `${i.qty} x ${pkr(i.unitPrice)}`, r: pkr(i.qty * i.unitPrice) },
      { t: "text", v: `SKU ${i.sku}${i.grade ? ` · Grade ${i.grade}` : ""}`, small: true },
    ]),
    { t: "rule" },
    ...(o.discount > 0 ? [{ t: "row" as const, l: "Discount", r: `-${pkr(o.discount)}` }] : []),
    { t: "row", l: "TOTAL", r: pkr(o.total), bold: true, big: true },
    ...(o.refundedTotal > 0 ? [{ t: "row" as const, l: "Refunded", r: `-${pkr(o.refundedTotal)}` }] : []),
    { t: "text", v: `Paid by: ${o.payments[0]?.method ?? "-"} (${o.paymentStatus})` },
    ...(o.customer
      ? ([
          { t: "rule" },
          { t: "text", v: "PB REWARDS", align: "center", bold: true },
          { t: "text", v: `Rewards ID: ${o.customer.passportNo}` },
          { t: "row", l: "Points earned", r: `+${earned}` },
          ...(usedPts > 0 ? [{ t: "row" as const, l: "Points used", r: `-${usedPts}` }, ...used.flatMap((t) => (t.reward ? [{ t: "text" as const, v: `Reward: ${t.reward.name}`, small: true }] : []))] : []),
          ...(balance != null ? [{ t: "row" as const, l: "Points balance", r: String(balance), bold: true }] : []),
          { t: "text", v: "Check points & rewards at pbmobiles.com/account", small: true },
        ] satisfies ReceiptLine[])
      : []),
    { t: "rule" },
    { t: "text", v: "Thank you for shopping with us!", align: "center" },
    { t: "text", v: "Returns & warranty: see pbmobiles.com/returns", align: "center", small: true },
  ];
  return (
    <>
      <ReceiptPaper lines={lines} settings={settings} />
      <div className="mt-6"><PrintReceipt lines={lines} settings={settings} /></div>
      <p className="mt-4 flex justify-center gap-4 text-sm print:hidden"><Link href="/admin/printer" className="underline">Printer settings</Link><Link href="/admin/pos" className="underline">Back to POS</Link></p>
    </>
  );
}
