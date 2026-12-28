import { requireStaffPage } from "@/lib/staff";

export const dynamic = "force-dynamic";

/** Receipts stand alone (28 Dec 2026): no menu around them, so nothing but the receipt takes up paper. */
export default async function ReceiptLayout({ children }: { children: React.ReactNode }) {
  await requireStaffPage();
  return <div className="receipt-page min-h-screen bg-white p-4 text-black print:p-0">{children}</div>;
}
