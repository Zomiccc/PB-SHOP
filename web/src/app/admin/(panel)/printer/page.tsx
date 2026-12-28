import { BRAND } from "@/lib/constants";
import { getSetting } from "@/lib/settings";
import { requireStaffPage } from "@/lib/staff";
import { PageTitle } from "@/components/admin/Primitives";
import { PrinterSetup } from "@/components/admin/PrinterSetup";

export const metadata = { title: "Printer settings" };

export default async function PrinterPage() {
  await requireStaffPage();
  const settings = await getSetting("receiptPrinter");
  return (
    <>
      <div className="print:hidden"><PageTitle title="Printer settings" sub="Choose how receipts print, the paper size, then press Test print." /></div>
      <PrinterSetup settings={settings} shop={{ address: BRAND.address, phone: BRAND.phone }} />
    </>
  );
}
