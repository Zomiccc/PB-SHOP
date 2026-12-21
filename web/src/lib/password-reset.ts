import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { notify } from "./notify";

/**
 * Customer "Forgot password" (Dec 2026). Chosen over a universal password (anyone who learns it can open every
 * account and spend their PB Points) and over phone-only login (needs a paid SMS gateway for every login). How it works:
 *  1. The customer enters their mobile number; a 6-digit code goes to them by WhatsApp / SMS / email — whichever
 *     channel the shop has switched on.
 *  2. With no channel switched on, or no message received, staff can give a code at the counter (Admin →
 *     Customers) after checking the customer is who they say they are.
 *  3. Code + new password → the password is changed and the customer is signed in.
 * Only a hash of the code is kept. Each code lasts 15 minutes, allows 5 tries and works once; a new code cancels older ones.
 */

const TTL_MS = 15 * 60_000;
const MAX_TRIES = 5;
const hash = (code: string) => createHash("sha256").update(`pb-reset:${code}`).digest("hex");
const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

export class ResetError extends Error {}

/** Can a code be sent automatically? (False until WhatsApp, SMS or email keys are added.) */
export const canSendCodes = () => Boolean((process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) || process.env.SMS_API_URL || process.env.RESEND_API_KEY);

async function issue(customerId: string, via: string, staffId?: string) {
  const code = newCode();
  await db.$transaction([
    db.passwordReset.updateMany({ where: { customerId, usedAt: null }, data: { usedAt: new Date() } }),
    db.passwordReset.create({ data: { customerId, codeHash: hash(code), via, staffId, expiresAt: new Date(Date.now() + TTL_MS) } }),
  ]);
  return code;
}

/** Step 1 (customer). Always resolves the same way whether or not the number has an account, so numbers can't be probed. */
export async function requestReset(phone: string) {
  const c = await db.customer.findUnique({ where: { phone }, select: { id: true, phone: true, email: true, passwordHash: true } });
  if (!c?.passwordHash) return;
  const code = await issue(c.id, "MESSAGE");
  await notify({ to: { phone: c.phone, email: c.email }, subject: "Your PB Mobiles password reset code", text: `Your PB Mobiles password reset code is ${code}. It works for 15 minutes. If you didn't ask for it, ignore this message.` });
}

/** Counter code (staff, after checking the customer in person or on a call). Returns the code to read out once. */
export async function staffResetCode(customerId: string, staffId: string) {
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { passwordHash: true } });
  if (!c) throw new ResetError("Customer not found");
  if (!c.passwordHash) throw new ResetError("This customer has no online account yet — they can register on the website.");
  return issue(customerId, "STAFF", staffId);
}

/** Step 2 (customer): code + new password. Returns the customer id to sign in. */
export async function completeReset(phone: string, code: string, password: string) {
  if (password.length < 8) throw new ResetError("Use at least 8 characters");
  const c = await db.customer.findUnique({ where: { phone }, select: { id: true, passwordHash: true } });
  const wrong = new ResetError("That code is wrong or has expired. Ask for a new one.");
  if (!c?.passwordHash) throw wrong;
  const r = await db.passwordReset.findFirst({ where: { customerId: c.id, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!r || r.attempts >= MAX_TRIES) throw wrong;
  const a = Buffer.from(r.codeHash, "hex");
  const b = Buffer.from(hash(code.replace(/\D/g, "")), "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await db.passwordReset.update({ where: { id: r.id }, data: { attempts: { increment: 1 } } });
    throw wrong;
  }
  await db.$transaction([
    db.passwordReset.update({ where: { id: r.id }, data: { usedAt: new Date() } }),
    db.customer.update({ where: { id: c.id }, data: { passwordHash: await bcrypt.hash(password, 10) } }),
  ]);
  return c.id;
}
