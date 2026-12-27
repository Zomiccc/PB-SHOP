/**
 * One-off updates for 27 Dec 2026. Customer records: people who sold a used phone before the Customer Database existed get their record,
 * and older unlinked repairs / installment sales join a customer with the same mobile. Runs once per database (marked
 * in Setting), so customers the owner deletes later never come back.
 *   npx tsx scripts/upgrade-27dec.ts
 */
import { db } from "../src/lib/db";
import { customerForPhone } from "../src/lib/customers";

const KEY = "sellersLinked2026";

/** v6 took 20% out of the saved down payments; it is wanted again. Only the untouched "30,40,50" changes — never the owner's own list. */
async function restore20Percent() {
  const key = "migration.installments20";
  if (await db.setting.findUnique({ where: { key } })) return;
  const row = await db.setting.findUnique({ where: { key: "installmentCalc" } });
  if (row) {
    const cfg = JSON.parse(row.value) as { downPaymentOptions?: string };
    if (String(cfg.downPaymentOptions ?? "").replace(/\s/g, "") === "30,40,50") {
      await db.setting.update({ where: { key: "installmentCalc" }, data: { value: JSON.stringify({ ...cfg, minDownPaymentPercent: 20, downPaymentOptions: "20,30,40,50" }) } });
      console.log("Installment down payments start at 20% again.");
    }
  }
  await db.setting.create({ data: { key, value: JSON.stringify({ at: new Date().toISOString() }) } });
}

async function linkSellers() {
  if (await db.setting.findUnique({ where: { key: KEY } })) return;
  let sellers = 0;
  for (const p of await db.usedPhonePurchase.findMany({ where: { customerId: null }, orderBy: { createdAt: "asc" } })) {
    await db.$transaction(async (tx) => {
      const c = await customerForPhone(tx, p.sellerName, p.sellerPhone);
      if (c) await tx.usedPhonePurchase.update({ where: { id: p.id }, data: { customerId: c.id } });
      if (c) sellers++;
    });
  }
  const byPhone = async (phone: string) => (await db.customer.findUnique({ where: { phone }, select: { id: true } }))?.id;
  for (const r of await db.repairRequest.findMany({ where: { customerId: null }, select: { id: true, phone: true } })) {
    const customerId = await byPhone(r.phone);
    if (customerId) await db.repairRequest.update({ where: { id: r.id }, data: { customerId } });
  }
  for (const s of await db.installmentSale.findMany({ where: { customerId: null }, select: { id: true, customerPhone: true } })) {
    const customerId = await byPhone(s.customerPhone);
    if (customerId) await db.installmentSale.update({ where: { id: s.id }, data: { customerId } });
  }
  await db.setting.create({ data: { key: KEY, value: JSON.stringify({ sellers }) } });
  console.log(`Customer Database: ${sellers} past seller(s) linked.`);
}

async function main() {
  await restore20Percent();
  await linkSellers();
}

main().finally(() => db.$disconnect());
