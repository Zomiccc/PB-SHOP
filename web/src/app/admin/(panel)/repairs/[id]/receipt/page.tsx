import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { pkr } from "@/lib/format";
import { requireStaffPage } from "@/lib/staff";
import { BRAND, REPAIR_CATEGORIES } from "@/lib/constants";
import { REPAIR_PAYMENT_METHODS, repairCharge, type RepairPaymentMethod } from "@/lib/repair-sales";
import { PrintButton } from "@/components/admin/PrintButton";

export const metadata = { title: "Repair receipt" };

/** 80mm sale receipt for a billed repair (27 Dec 2026). Never shows the parts cost or the shop's profit. */
export default async function RepairReceiptPage(props: PageProps<"/admin/repairs/[id]/receipt">) {
  await requireStaffPage();
  const { id } = await props.params;
  const r = await db.repairRequest.findUnique({ where: { id }, include: { customer: true, loyaltyTx: { where: { type: "EARN" } } } });
  if (!r?.billedAt) notFound();
  const by = r.billedById ? await db.staff.findUnique({ where: { id: r.billedById }, select: { name: true } }) : null;
  const earned = r.loyaltyTx.reduce((s, t) => s + t.points, 0);
  const line = <p className="my-2 border-t border-dashed border-black" />;
  return (
    <div className="fixed inset-0 z-[100] overflow-auto bg-white p-6 print:p-0">
      <div className="print-area mx-auto w-[300px] font-mono text-[12px] leading-snug text-black">
        <p className="text-center text-base font-bold">PB MOBILES</p>
        <p className="text-center">&amp; Repairing Lab</p>
        <p className="text-center">{BRAND.address}</p>
        <p className="text-center">{BRAND.phone}</p>
        {line}
        <p>Repair receipt: {r.ref}</p>
        <p>{r.billedAt.toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</p>
        {by && <p>Served by: {by.name}</p>}
        <p>Customer: {r.name}</p>
        <p>Mobile: {r.phone}</p>
        {line}
        <p className="font-bold">{r.brand} {r.model}</p>
        {r.imei && <p className="text-[10px]">IMEI/serial {r.imei}</p>}
        <p className="flex justify-between"><span>{r.category === "OTHER" ? "Repair" : REPAIR_CATEGORIES[r.category as keyof typeof REPAIR_CATEGORIES] ?? "Repair"}</span><span>{pkr(r.finalPrice ?? r.quote ?? 0)}</span></p>
        <p className="whitespace-pre-line text-[10px]">{r.description.slice(0, 200)}</p>
        {line}
        {!!r.rewardDiscount && <p className="flex justify-between"><span>PB Rewards discount</span><span>-{pkr(r.rewardDiscount)}</span></p>}
        <p className="flex justify-between text-sm font-bold"><span>TOTAL</span><span>{pkr(repairCharge(r))}</span></p>
        <p>Paid by: {REPAIR_PAYMENT_METHODS[r.paymentMethod as RepairPaymentMethod] ?? "-"}{r.status === "CANCELLED" ? " (CANCELLED)" : ""}</p>
        {r.customer && (
          <>
            {line}
            <p className="text-center font-bold">PB REWARDS</p>
            <p>Rewards ID: {r.customer.passportNo}</p>
            <p className="flex justify-between"><span>Points earned</span><span>+{earned}</span></p>
            <p className="flex justify-between font-bold"><span>Points balance</span><span>{r.customer.loyaltyPoints}</span></p>
            <p className="text-[10px]">Check points &amp; rewards at pbmobiles.com/account</p>
          </>
        )}
        {line}
        <p className="text-center">Thank you for choosing PB Mobiles!</p>
        <p className="text-center text-[10px]">Keep this receipt — bring it when you collect your phone</p>
        <div className="mt-4 flex items-center justify-center gap-4 print:hidden"><PrintButton /><Link href="/admin/repairs" className="underline">Back to repairs</Link></div>
      </div>
    </div>
  );
}
