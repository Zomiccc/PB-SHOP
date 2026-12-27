import Link from "next/link";
import { db } from "@/lib/db";
import { pkr } from "@/lib/format";
import { ITEM_CATEGORIES, REPAIR_STATUSES } from "@/lib/constants";
import { financeReport } from "@/lib/reports";
import { expenseTotals } from "@/lib/expenses";
import { backOfficeSummary } from "@/lib/back-office";
import { requireStaffPage } from "@/lib/staff";
import { Badge, FilterLink, PageTitle, Panel, Stat, Table, Td, dt } from "@/components/admin/Primitives";
import { BarChart } from "@/components/admin/BarChart";

export const metadata = { title: "Back Office" };

const RANGES = { "7": 7, "30": 30, "90": 90 } as const;

/** Back Office (27 Dec 2026, was Reports): sales and profit from the shop, repairs and installments. Owner only. */
export default async function BackOfficePage(props: PageProps<"/admin/back-office">) {
  await requireStaffPage({ superAdmin: true });
  const sp = await props.searchParams;
  const range = (typeof sp.range === "string" && sp.range in RANGES ? sp.range : "30") as keyof typeof RANGES;
  const days = RANGES[range];
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const since = new Date(start.getTime() - (days - 1) * 86400_000);
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  // Custom date range (PKT) overrides the quick ranges.
  const from = one("from") ? new Date(`${one("from")}T00:00:00+05:00`) : since;
  const to = one("to") ? new Date(`${one("to")}T23:59:59+05:00`) : new Date();
  const filters = { from, to, category: one("category") in ITEM_CATEGORIES ? one("category") : undefined, staffId: one("staff") || undefined, item: one("item") || undefined, type: ["PURCHASE", "SALE", "RETURN", "ADJUST", "CANCEL", "RECEIVED"].includes(one("type")) ? one("type") : undefined };

  const [finance, office, orders, repairs, variants, staff, expenses] = await Promise.all([
    financeReport(filters),
    backOfficeSummary(from, to),
    db.order.findMany({ where: { createdAt: { gte: since } }, include: { items: true } }),
    db.repairRequest.findMany({ where: { createdAt: { gte: from, lte: to } } }),
    db.variant.findMany({ where: { active: true, product: { active: true } }, include: { product: true } }),
    db.staff.findMany({ include: { ordersHandled: { where: { createdAt: { gte: since }, paymentStatus: "PAID" } }, repairChanges: { where: { createdAt: { gte: since } } } } }),
    expenseTotals(),
  ]);
  const paid = orders.filter((o) => o.paymentStatus === "PAID");
  const byDay = Array.from({ length: days }, (_, i) => {
    const d = new Date(since.getTime() + i * 86400_000);
    return { label: d.toLocaleDateString("en-PK", { day: "numeric", month: "short" }), value: paid.filter((o) => o.createdAt.toDateString() === d.toDateString()).reduce((s, o) => s + o.total, 0) };
  });
  const top = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const o of paid) for (const i of o.items) {
    const t = top.get(i.sku) ?? { name: i.name, qty: 0, revenue: 0 };
    t.qty += i.qty;
    t.revenue += i.qty * i.unitPrice;
    top.set(i.sku, t);
  }
  const topList = [...top.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10);
  const repairByStatus = REPAIR_STATUSES.map((s) => ({ label: s.label.split(" ")[0], value: repairs.filter((r) => r.status === s.key).length }));
  const low = variants.filter((v) => v.stockQty <= v.lowStockThreshold);

  return (
    <>
      <PageTitle title="Back Office" sub={one("from") || one("to") ? `${from.toLocaleDateString("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" })} – ${to.toLocaleDateString("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" })} · owner only` : `Last ${days} days · owner only`}>
        {Object.keys(RANGES).map((r) => <FilterLink key={r} href={`/admin/back-office?range=${r}`} active={range === r}>{r} days</FilterLink>)}
        <Link href={`/api/admin/export?type=orders&days=${days}`} className="btn btn-ghost !py-2 !text-sm text-ink"><span>Export orders CSV</span></Link>
        <Link href="/api/admin/export?type=inventory" className="btn btn-ghost !py-2 !text-sm text-ink"><span>Export inventory CSV</span></Link>
      </PageTitle>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Total sales" value={pkr(office.totalSales)} hint="Shop + repairs + installments" />
        <Stat label="Shop sales" value={pkr(office.shop.sales)} hint={`${office.shop.count} orders · ${office.shop.inStore} in-store · ${office.shop.count - office.shop.inStore} online`} />
        <Stat label="Repair sales" value={pkr(office.repair.sales)} hint={`${office.repair.count} billed or delivered`} />
        <Stat label="Installment sales" value={pkr(office.installment.sales)} hint={`${office.installment.count} phone(s), at retail price`} />
        <Stat label="Total profit" value={pkr(office.totalProfit)} tone="gold" hint="Before expenses" />
        <Stat label="Shop profit" value={pkr(office.shop.profit)} hint={office.shop.uncosted ? `${office.shop.uncosted} item(s) without a purchase price left out` : "Selling price − purchase price"} />
        <Stat label="Repair profit" value={pkr(office.repair.profit)} hint={office.repair.noParts ? `Price − parts · ${office.repair.noParts} with no parts cost entered` : "Price − parts cost"} />
        <Stat label="Installment profit" value={pkr(office.installment.profit)} hint={office.installment.needCost.length ? `${office.installment.needCost.length} sale(s) need the phone cost` : "Price − phone cost + commission"} />
        <Stat label="Average order" value={pkr(office.shop.count ? Math.round(office.shop.sales / office.shop.count) : 0)} />
        <Stat label="Repairs booked" value={repairs.length} hint={`${repairs.filter((r) => r.status === "COMPLETED").length} completed`} />
      </div>

      {office.installment.needCost.length > 0 && (
        <Panel title="Installment sales that need the phone cost" className="mt-6">
          <p className="mb-3 text-sm text-muted">Their profit isn&apos;t counted yet. Open each one and enter what the phone cost the shop (and any commission from the finance company).</p>
          <ul className="flex flex-wrap gap-2 text-sm">
            {office.installment.needCost.slice(0, 30).map((s) => <li key={s.id}><Link href={`/admin/installments/sales/${s.id}#profit`} className="inline-block rounded-lg bg-white/5 px-3 py-2 hover:text-blue"><b>{s.ref}</b> · {s.phoneModel}</Link></li>)}
          </ul>
        </Panel>
      )}

      {/* Daily and monthly expenses (Nov 2026): shop expenses + repair parts & tools, in Pakistan time. */}
      <Panel title="Expenses" className="mt-6" action={<span className="flex gap-3 text-sm"><Link href="/admin/expenses" className="text-blue">Daily expenses →</Link><Link href="/admin/repair-expenses" className="text-blue">Repair parts & tools →</Link><Link href="/admin/rewards-gifting" className="text-blue">Rewards gifting →</Link></span>}>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Stat label="Today" value={pkr(expenses.today.total)} hint={`Shop ${pkr(expenses.today.daily)} · repair ${pkr(expenses.today.repair)} · gifts ${pkr(expenses.today.gift)}`} />
          <Stat label={`This month (${expenses.month.label})`} value={pkr(expenses.month.total)} />
          <Stat label="Daily expenses this month" value={pkr(expenses.month.daily)} />
          <Stat label="Repair parts & tools this month" value={pkr(expenses.month.repair)} />
          <Stat label="Rewards gifting this month" value={pkr(expenses.month.gift)} />
        </div>
        {expenses.byCategory.length > 0 && (
          <ul className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {expenses.byCategory.map(([c, v]) => (
              <li key={c} className="flex justify-between border-b border-ink/5 py-1"><span className="text-muted">{c}</span><b>{pkr(v)}</b></li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Shop items — investment, revenue & profit" className="mt-6">
        <form className="mb-5 grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-7">
          <input type="hidden" name="range" value={range} />
          <input name="item" defaultValue={one("item")} placeholder="Item / Item No. / IMEI" aria-label="Item" className="field !py-2 lg:col-span-2" />
          <select name="category" defaultValue={one("category")} aria-label="Category" className="field !py-2">
            <option value="">All categories</option>
            {Object.entries(ITEM_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select name="staff" defaultValue={one("staff")} aria-label="Employee" className="field !py-2">
            <option value="">All employees</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select name="type" defaultValue={one("type")} aria-label="Transaction type" className="field !py-2">
            <option value="">All transactions</option>
            {["PURCHASE", "SALE", "RETURN", "CANCEL", "ADJUST"].map((t) => <option key={t}>{t}</option>)}
          </select>
          <input type="date" name="from" defaultValue={one("from")} aria-label="From" className="field !py-2" />
          <input type="date" name="to" defaultValue={one("to")} aria-label="To" className="field !py-2" />
          <button className="btn btn-primary !py-2 !text-sm sm:col-span-3 lg:col-span-7 lg:justify-self-start">Apply filters</button>
        </form>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Investment (purchases)" value={pkr(finance.summary.investment)} hint={`${finance.summary.unitsPurchased} units bought`} />
          <Stat label="Revenue (paid sales)" value={pkr(finance.summary.revenue)} hint={`${finance.summary.unitsSold} units sold`} />
          <Stat label="Profit" value={pkr(finance.summary.profit)} hint={finance.summary.uncostedLines ? `${finance.summary.uncostedLines} sale line(s) without a purchase price excluded` : "Revenue − cost of units sold"} />
          <Stat label="Margin" value={finance.summary.margin != null ? `${finance.summary.margin}%` : "—"} />
        </div>
        <div className="mt-5">
          <Table head={["When", "Item", "Type", "Qty", "Unit price", "Employee", "Reference"]} empty="No transactions match these filters.">
            {finance.movements.map((m) => (
              <tr key={m.id}>
                <Td className="whitespace-nowrap text-xs text-muted">{dt(m.createdAt)}</Td>
                <Td>{m.variant.product.name} <span className="font-mono text-xs text-muted">{m.variant.sku}</span></Td>
                <Td><Badge tone={m.qtyChange > 0 ? "green" : "red"}>{m.type}</Badge></Td>
                <Td>{m.qtyChange > 0 ? `+${m.qtyChange}` : m.qtyChange}</Td>
                <Td>{m.unitPrice != null ? pkr(m.unitPrice) : "—"}</Td>
                <Td className="text-xs">{m.staff?.name ?? "Online"}</Td>
                <Td className="text-xs">{m.order ? <Link href={`/admin/orders/${m.orderId}`} className="text-blue">{m.order.number}</Link> : m.reference ?? m.reason}</Td>
              </tr>
            ))}
          </Table>
        </div>
      </Panel>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Shop revenue by day"><BarChart data={byDay} label="Revenue (PKR)" unit="thousands" /></Panel>
        <Panel title="Repairs booked in period, by current status"><BarChart data={repairByStatus} label="Repairs" /></Panel>
        <Panel title="Top products by revenue">
          <Table head={["Product", "SKU", "Units", "Revenue"]} empty="No paid sales in this period.">
            {topList.map(([sku, t]) => (
              <tr key={sku}><Td>{t.name}</Td><Td className="font-mono text-xs">{sku}</Td><Td>{t.qty}</Td><Td className="font-semibold">{pkr(t.revenue)}</Td></tr>
            ))}
          </Table>
        </Panel>
        <Panel title="Staff activity">
          <Table head={["Employee", "Role", "Paid sales", "Sales value", "Repair updates"]}>
            {staff.map((s) => (
              <tr key={s.id}>
                <Td>{s.name}</Td>
                <Td className="text-xs">{s.role === "SUPER_ADMIN" ? "Owner" : "Employee"}</Td>
                <Td>{s.ordersHandled.length}</Td>
                <Td>{pkr(s.ordersHandled.reduce((a, o) => a + o.total, 0))}</Td>
                <Td>{s.repairChanges.length}</Td>
              </tr>
            ))}
          </Table>
        </Panel>
        <Panel title={`Low-stock report (${low.length})`} className="xl:col-span-2">
          <Table head={["Item", "SKU", "On hand", "Alert at", "Price"]} empty="Nothing low.">
            {low.map((v) => (
              <tr key={v.id}><Td>{v.product.name} <span className="text-xs text-muted">{[v.storage, v.color].filter(Boolean).join(" ")}</span></Td><Td className="font-mono text-xs">{v.sku}</Td><Td className="font-semibold">{v.stockQty}</Td><Td>{v.lowStockThreshold}</Td><Td>{pkr(v.salePrice ?? v.price)}</Td></tr>
            ))}
          </Table>
        </Panel>
      </div>
    </>
  );
}
