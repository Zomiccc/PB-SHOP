import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { pkr } from "@/lib/format";
import { receiptHead, type ReceiptLine } from "@/lib/receipt";
import { getSetting } from "@/lib/settings";
import { requireStaffPage } from "@/lib/staff";
import { BRAND, REPAIR_CATEGORIES } from "@/lib/constants";
import { REPAIR_PAYMENT_METHODS, repairBilled, type RepairPaymentMethod } from "@/lib/repair-sales";
import { PrintReceipt, ReceiptPaper } from "@/components/admin/Receipt";

export const metadata = { title: "Repair receipt" };

/** Sale receipt for a billed repair (27 Dec 2026). Never shows the parts cost or the shop's profit. */
export default async function RepairReceiptPage(props: PageProps<"/admin/repairs/[id]/receipt">) {
  await requireStaffPage();
  const { id } = await props.params;
  const [r, settings] = await Promise.all([db.repairRequest.findUnique({ where: { id }, include: { customer: true, loyaltyTx: { where: { type: "EARN" } } } }), getSetting("receiptPrinter")]);
  if (!r?.billedAt) notFound();
  const by = r.billedById ? await db.staff.findUnique({ where: { id: r.billedById }, select: { name: true } }) : null;
  const earned = r.loyaltyTx.reduce((s, t) => s + t.points, 0);
  const work = r.category === "OTHER" ? "Repair" : (REPAIR_CATEGORIES[r.category as keyof typeof REPAIR_CATEGORIES] ?? "Repair");
  const lines: ReceiptLine[] = [
    ...receiptHead(BRAND),
    { t: "text", v: `Repair receipt: ${r.ref}` },
    { t: "text", v: r.billedAt.toLocaleString("en-PK", { timeZone: "Asia/Karachi" }) },
    ...(by ? [{ t: "text" as const, v: `Served by: ${by.name}` }] : []),
    { t: "text", v: `Customer: ${r.name}` },
    { t: "text", v: `Mobile: ${r.phone}` },
    { t: "rule" },
    { t: "text", v: `${r.brand} ${r.model}`, bold: true },
    ...(r.imei ? [{ t: "text" as const, v: `IMEI/serial ${r.imei}`, small: true }] : []),
    { t: "row", l: work, r: pkr(r.finalPrice ?? r.quote ?? 0) },
    { t: "text", v: r.description.slice(0, 200), small: true },
    { t: "rule" },
    ...(r.rewardDiscount ? [{ t: "row" as const, l: "PB Rewards discount", r: `-${pkr(r.rewardDiscount)}` }] : []),
    { t: "row", l: "TOTAL", r: pkr(repairBilled(r)), bold: true, big: true },
    ...(r.refundedTotal > 0 ? [{ t: "row" as const, l: "Refunded", r: `-${pkr(r.refundedTotal)}` }] : []),
    { t: "text", v: `Paid by: ${REPAIR_PAYMENT_METHODS[r.paymentMethod as RepairPaymentMethod] ?? "-"}${r.status === "CANCELLED" ? " (CANCELLED)" : ""}` },
    ...(r.customer
      ? ([
          { t: "rule" },
          { t: "text", v: "PB REWARDS", align: "center", bold: true },
          { t: "text", v: `Rewards ID: ${r.customer.passportNo}` },
          { t: "row", l: "Points earned", r: `+${earned}` },
          { t: "row", l: "Points balance", r: String(r.customer.loyaltyPoints), bold: true },
          { t: "text", v: "Check points & rewards at pbmobiles.com/account", small: true },
        ] satisfies ReceiptLine[])
      : []),
    { t: "rule" },
    { t: "text", v: "Thank you for choosing PB Mobiles!", align: "center" },
    { t: "text", v: "Keep this receipt - bring it when you collect your phone", align: "center", small: true },
  ];
  return (
    <>
      <ReceiptPaper lines={lines} settings={settings} />
      <div className="mt-6"><PrintReceipt lines={lines} settings={settings} /></div>
      <p className="mt-4 flex justify-center gap-4 text-sm print:hidden"><Link href="/admin/printer" className="underline">Printer settings</Link><Link href="/admin/repairs" className="underline">Back to repairs</Link></p>
    </>
  );
}
