import Link from "next/link";
import { DeskTabs } from "@/components/admin/DeskTabs";
import { db } from "@/lib/db";
import { pkr } from "@/lib/format";
import { like } from "@/lib/search";
import type { Prisma } from "@prisma/client";
import { PageTitle, Panel, Table, Td, dt } from "@/components/admin/Primitives";

export const metadata = { title: "Purchase Book" };

/** Phones bought from the public (master brief §6). Each record keeps the seller's CNIC front + back. */
export default async function UsedPurchasesPage(props: PageProps<"/admin/used-phones">) {
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const digits = q.replace(/\D/g, "");
  // CNICs are saved as 35202-1234567-1: put the dashes in the same places for a number typed without them.
  const cnic = [digits.slice(0, 5), digits.slice(5, 12), digits.slice(12, 13)].filter(Boolean).join("-");
  // Mobiles are saved as 0300…: +92 300… finds them too.
  const mobile = digits.startsWith("92") ? `0${digits.slice(2)}` : digits;
  const where: Prisma.UsedPhonePurchaseWhereInput = q
    ? { OR: [{ sellerName: like(q) }, { model: like(q) }, { ref: { contains: q.toUpperCase() } }, { imei: { contains: q.replace(/\s/g, "") } }, ...(digits.length >= 4 ? [{ sellerPhone: { contains: mobile } }, { sellerCnic: { contains: cnic } }] : [])] }
    : {};
  const [list, total] = await Promise.all([
    db.usedPhonePurchase.findMany({ where, orderBy: { createdAt: "desc" }, take: 500, include: { staff: true, variant: true, _count: { select: { attachments: true } } } }),
    db.usedPhonePurchase.count({ where }),
  ]);
  return (
    <>
      <DeskTabs tabs={[{ href: "/admin/used-phones/new", label: "Buy a used phone" }, { href: "/admin/used-phones", label: "Purchase Book" }]} active={1} />
      <PageTitle title="Purchase Book" sub="Every phone bought from a seller, with their ID documents, IMEI, grade and agreed price.">
        <form><input name="q" defaultValue={q} placeholder="Name, mobile, CNIC or IMEI" aria-label="Search" className="field !w-64 !rounded-full !py-2" /></form>
        <Link href="/admin/used-phones/new" className="btn btn-gold !py-2.5 !text-sm">+ Buy a used phone</Link>
      </PageTitle>
      <Panel>
        <Table head={["Ref & date", "Seller", "Mobile", "CNIC", "Phone", "IMEI", "Price paid"]} empty={q ? "No purchases match." : "No purchases yet."}>
          {list.map((p) => (
            <tr key={p.id}>
              <Td><Link href={`/admin/used-phones/${p.id}`} className="font-semibold hover:text-blue">{p.ref}</Link><span className="block text-xs text-muted">{dt(p.createdAt)} · {p.staff.name}</span></Td>
              <Td>{p.customerId ? <Link href={`/admin/customers/${p.customerId}`} className="font-semibold hover:text-blue">{p.sellerName}</Link> : <b>{p.sellerName}</b>}<span className="block text-xs text-muted">{p._count.attachments} documents</span></Td>
              <Td className="whitespace-nowrap">{p.sellerPhone}</Td>
              <Td className="whitespace-nowrap font-mono text-xs">{p.sellerCnic}</Td>
              <Td>{p.brand} {p.model}<span className="block text-xs text-muted">{[p.storage, p.color, `Grade ${p.grade}`].filter(Boolean).join(" · ")}</span></Td>
              <Td className="font-mono text-xs">{p.imei}{p.variant && <Link href={`/admin/products/${p.variant.productId}`} className="mt-1 block text-blue">In stock: {p.variant.sku}</Link>}</Td>
              <Td className="whitespace-nowrap font-semibold">{pkr(p.agreedPrice)}</Td>
            </tr>
          ))}
        </Table>
        {total > list.length && <p className="mt-3 text-xs text-muted">Showing the newest {list.length} of {total}. Search to find older ones.</p>}
      </Panel>
    </>
  );
}
