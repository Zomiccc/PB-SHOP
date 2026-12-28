import Link from "next/link";
import { BRAND } from "@/lib/constants";
import { testReceipt } from "@/lib/receipt";
import { getSetting } from "@/lib/settings";
import { requireStaffPage } from "@/lib/staff";
import { PrintReceipt, ReceiptPaper } from "@/components/admin/Receipt";

export const metadata = { title: "Test print" };

/** The test receipt on a page of its own, so the normal print window prints it like a real receipt. */
export default async function TestPrintPage(props: PageProps<"/admin/printer/test">) {
  await requireStaffPage();
  const sp = await props.searchParams;
  const saved = await getSetting("receiptPrinter");
  const pick = (k: "margin" | "scale", min: number, max: number) => {
    const n = typeof sp[k] === "string" ? Number(sp[k]) : NaN;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : saved[k];
  };
  const settings = { width: sp.width === "58" ? 58 : sp.width === "80" ? 80 : saved.width, margin: pick("margin", 0, 10), scale: pick("scale", 70, 130) };
  const lines = testReceipt(BRAND);
  return (
    <>
      <ReceiptPaper lines={lines} settings={settings} />
      <div className="mt-6"><PrintReceipt lines={lines} settings={settings} label="Test print" /></div>
      <p className="mt-4 text-center text-sm print:hidden"><Link href="/admin/printer" className="underline">Printer settings</Link></p>
    </>
  );
}
