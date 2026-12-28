import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { notify } from "./notify";
import { audit } from "./audit";
import { authSecret } from "./secret";
import { joinPassport } from "./passport";

/**
 * Customer "Forgot password" (Dec 2026). Chosen over a universal password (anyone who learns it can open every
 * account and spend their PB Points) and over phone-only login (needs a paid SMS gateway for every login). How it works:
 *  1. The customer enters their mobile number; a 6-digit code goes to them by WhatsApp / SMS / email — whichever
 *     channel the shop has switched on.
 *  2. With no channel switched on, or no message received, the owner and authorised staff see the code in Admin →
 *     Password resets, and give it after checking the customer is who they say they are.
 *  3. Code + new password → the password is changed and the customer is signed in.
 * The code is checked against a hash. An encrypted copy is kept only while the code can still be used, so admin can
 * show it. Each code lasts 15 minutes, allows 5 tries and works once; a new code cancels older ones.
 */

const TTL_MS = 15 * 60_000;
const MAX_TRIES = 5;
const hash = (code: string) => createHash("sha256").update(`pb-reset:${code}`).digest("hex");
const key = () => createHash("sha256").update(`pb-reset-key:${authSecret()}`).digest();

function seal(code: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(code, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

function open(sealed: string) {
  try {
    const b = Buffer.from(sealed, "base64");
    const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null; // the site's secret was changed since
  }
}

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

export class ResetError extends Error {}

/** Can a code be sent automatically? (False until WhatsApp, SMS or email keys are added.) */
export const canSendCodes = () => Boolean((process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) || process.env.SMS_API_URL || process.env.RESEND_API_KEY);

async function issue(customerId: string, via: string, staffId?: string) {
  const code = newCode();
  await db.$transaction([
    db.passwordReset.updateMany({ where: { customerId, usedAt: null }, data: { usedAt: new Date(), outcome: "REPLACED", codeEnc: null } }),
    db.passwordReset.create({ data: { customerId, codeHash: hash(code), codeEnc: seal(code), via, staffId, expiresAt: new Date(Date.now() + TTL_MS) } }),
  ]);
  return code;
}

/**
 * Step 1 (customer). Always resolves the same way whether or not the number has an account, so numbers can't be probed —
 * but admin always sees the request (28 Dec 2026). Someone the shop knows from a sale or repair, without an
 * online password yet, gets a code too: it lets them set their first one. An unknown number is listed without a code.
 */
export async function requestReset(phone: string) {
  const c = await db.customer.findUnique({ where: { phone }, select: { id: true, phone: true, email: true } });
  if (!c) {
    await db.$transaction([
      db.passwordReset.deleteMany({ where: { phone, outcome: "NO_ACCOUNT" } }),
      db.passwordReset.create({ data: { customerId: "", phone, codeHash: "", via: "MESSAGE", outcome: "NO_ACCOUNT", expiresAt: new Date() } }),
    ]);
    return;
  }
  const code = await issue(c.id, "MESSAGE");
  await notify({ to: { phone: c.phone, email: c.email }, subject: "Your PB Mobiles password reset code", text: `Your PB Mobiles password reset code is ${code}. It works for 15 minutes. If you didn't ask for it, ignore this message.` });
}

/** Counter code (staff, after checking the customer in person or on a call). Returns the code to read out once. */
export async function staffResetCode(customerId: string, staffId: string) {
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!c) throw new ResetError("Customer not found");
  return issue(customerId, "STAFF", staffId);
}

/** Step 2 (customer): code + new password. Returns the customer id to sign in. */
export async function completeReset(phone: string, code: string, password: string) {
  if (password.length < 8) throw new ResetError("Use at least 8 characters");
  const c = await db.customer.findUnique({ where: { phone }, select: { id: true, name: true, passwordHash: true } });
  const wrong = new ResetError("That code is wrong or has expired. Ask for a new one.");
  if (!c) throw wrong;
  const r = await db.passwordReset.findFirst({ where: { customerId: c.id, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!r || r.attempts >= MAX_TRIES) throw wrong;
  const a = Buffer.from(r.codeHash, "hex");
  const b = Buffer.from(hash(code.replace(/\D/g, "")), "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await db.passwordReset.update({ where: { id: r.id }, data: { attempts: { increment: 1 } } });
    throw wrong;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await db.$transaction(async (tx) => {
    // Works once, even if two requests arrive together.
    if (!(await tx.passwordReset.updateMany({ where: { id: r.id, usedAt: null }, data: { usedAt: new Date(), outcome: "USED", codeEnc: null } })).count) throw wrong;
    await tx.customer.update({ where: { id: c.id }, data: { passwordHash } });
    // Their first password: the same as claiming their profile on the website.
    if (!c.passwordHash) await joinPassport(tx, c.id, { verified: true });
  });
  await audit({ action: "CUSTOMER_PASSWORD_RESET", entityType: "CUSTOMER", entityId: c.id, recordLabel: `${c.name} · password changed with a reset code`, after: { codeRequested: r.createdAt.toISOString(), via: r.via } });
  return c.id;
}

export type ResetStatus = "WAITING" | "USED" | "LOCKED" | "EXPIRED" | "NO_ACCOUNT";
/** Requests waiting for a customer to use their code (the number on the menu). */
export const waitingResets = (now = new Date()) => db.passwordReset.count({ where: { usedAt: null, expiresAt: { gt: now }, attempts: { lt: MAX_TRIES } } });

/** Admin → Password resets: the last week's requests, newest first. The code is shown only while it still works. */
export async function listResets(now = new Date()) {
  const week = new Date(now.getTime() - 7 * 86400_000);
  await db.passwordReset.updateMany({ where: { expiresAt: { lt: now }, codeEnc: { not: null } }, data: { codeEnc: null } });
  const rows = await db.passwordReset.findMany({ where: { createdAt: { gte: week }, OR: [{ outcome: null }, { outcome: { in: ["USED", "NO_ACCOUNT"] } }] }, orderBy: { createdAt: "desc" }, take: 100 });
  const [customers, staff] = await Promise.all([
    db.customer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } }, select: { id: true, name: true, phone: true } }),
    db.staff.findMany({ where: { id: { in: rows.flatMap((r) => (r.staffId ? [r.staffId] : [])) } }, select: { id: true, name: true } }),
  ]);
  type Row = { id: string; customer: { id: string | null; name: string; phone: string }; status: ResetStatus; code: string | null; createdAt: Date; expiresAt: Date; givenBy: string | null };
  return rows.flatMap((r): Row[] => {
    if (r.outcome === "NO_ACCOUNT") return [{ id: r.id, customer: { id: null, name: "Not a customer yet", phone: r.phone ?? "" }, status: "NO_ACCOUNT", code: null, createdAt: r.createdAt, expiresAt: r.expiresAt, givenBy: null }];
    const customer = customers.find((c) => c.id === r.customerId);
    if (!customer) return [];
    const status: ResetStatus = r.usedAt ? "USED" : r.expiresAt <= now ? "EXPIRED" : r.attempts >= MAX_TRIES ? "LOCKED" : "WAITING";
    return [{ id: r.id, customer, status, code: status === "WAITING" && r.codeEnc ? open(r.codeEnc) : null, createdAt: r.createdAt, expiresAt: r.expiresAt, givenBy: staff.find((s) => s.id === r.staffId)?.name ?? null }];
  });
}
