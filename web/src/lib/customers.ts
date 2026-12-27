import type { Prisma } from "@prisma/client";
import { normalizePhone } from "./format";
import { nextRewardsId } from "./rewards-id";

export const MOBILE_RX = /^(\+92|0)?3\d{9}$/;

/** The Customer Database keeps one record per mobile number: finds it, or adds the person. */
export async function customerForPhone(tx: Prisma.TransactionClient, name: string, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  if (!MOBILE_RX.test(phone)) return null;
  return (await tx.customer.findUnique({ where: { phone } })) ?? (await tx.customer.create({ data: { name: name.trim() || "Walk-in customer", phone, passportNo: await nextRewardsId(tx) } }));
}
