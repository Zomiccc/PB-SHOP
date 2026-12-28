"use server";

import { redirect } from "next/navigation";
import { normalizePhone } from "@/lib/format";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { USED_WARRANTY } from "@/lib/constants";
import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/staff";
import { customerForPhone } from "@/lib/customers";
import { suggestCodes } from "@/lib/barcode";
import { assertVariantGrade } from "@/lib/grade";
import { assertImeiFree, receiveStock } from "@/lib/inventory";
import { HANDED_OVER, awardInstallmentPoints, followInstallmentImei, formatCnic, maskCnic, putBackInstallmentStock, reverseInstallmentPoints, takeInstallmentStock } from "@/lib/installments";
import { filesFrom, inspectUpload, MAX_FILES_PER_FORM, saveAttachment, type AttachmentKind } from "@/lib/attachments";
import { slugify } from "@/lib/format";
import type { FormState } from "./auth";
import { bool, int, optStr, run, str } from "./util";

const PHONE_RX = /^(\+92|0)?3\d{9}$/;
const CNIC_RX = /^\d{5}-?\d{7}-?\d$/;


/** CNIC front + back are mandatory; "other documents" optional. All are validated before anything is saved. */
async function collectIdDocuments(f: FormData) {
  if (!bool(f, "idConsent")) throw new Error("Show the customer the ID privacy notice and tick their agreement before taking their CNIC");
  const front = filesFrom(f, "cnicFront")[0];
  const back = filesFrom(f, "cnicBack")[0];
  if (!front) throw new Error("Upload the ID card — front");
  if (!back) throw new Error("Upload the ID card — back");
  const others = filesFrom(f, "attachments").slice(0, MAX_FILES_PER_FORM);
  const all: { file: File; kind: AttachmentKind }[] = [{ file: front, kind: "CNIC_FRONT" }, { file: back, kind: "CNIC_BACK" }, ...others.map((file) => ({ file, kind: "OTHER" as const }))];
  for (const a of all) await inspectUpload(a.file, a.kind);
  return all;
}

// ─────────────── New phone on installments (master brief §5) ───────────────

export async function createInstallmentSaleAction(_: FormState, f: FormData): Promise<FormState> {
  const staff = await requireStaff();
  let createdId: string | null = null;
  const res = await run(async () => {
    const phone = normalizePhone(str(f, "customerPhone"));
    const name = str(f, "customerName");
    const model = str(f, "phoneModel");
    const imei = optStr(f, "imei")?.replace(/\s/g, "") ?? null;
    if (name.length < 2) throw new Error("Enter the customer's full name");
    if (!PHONE_RX.test(phone)) throw new Error("Enter a valid mobile number, e.g. 0300 1234567");
    if (model.length < 2) throw new Error("Enter the phone model");
    if (imei && !/^[A-Za-z0-9-]{6,20}$/.test(imei)) throw new Error("IMEI should be 6–20 digits");
    const cnicDigits = (optStr(f, "cnicNumber") ?? "").replace(/\D/g, "");
    if (cnicDigits && cnicDigits.length !== 13) throw new Error("CNIC number should be 13 digits");
    const cnicNumber = cnicDigits ? `${cnicDigits.slice(0, 5)}-${cnicDigits.slice(5, 12)}-${cnicDigits.slice(12)}` : null;
    // Short form (Nov 2026): the financing company keeps the plan and the customer's ID in its own app.
    const listing = await db.installmentListing.findFirst({ where: { model } });
    const price = int(f, "phoneValue") ?? listing?.regularPrice ?? null;
    if (!price || price <= 0) throw new Error("Enter the phone's retail price");

    const stocked = imei ? await db.variant.findFirst({ where: { imei }, select: { costPrice: true } }) : null;

    const sale = await db.$transaction(async (tx) => {
      const customer = (await customerForPhone(tx, name, phone))!;
      const count = await tx.installmentSale.count();
      const s = await tx.installmentSale.create({
        data: {
          ref: `PBI-${1001 + count}`,
          listingId: listing?.id ?? null,
          customerId: customer.id,
          customerName: name,
          customerPhone: phone,
          phoneModel: model,
          imei,
          cnicNumber,
          totalPrice: price,
          phoneValue: price,
          // The shop's cost of this very phone when its IMEI is in stock; otherwise the owner enters it later.
          phoneCost: stocked?.costPrice ?? null,
          downPayment: 0,
          monthlyPayment: 0,
          durationMonths: 0,
          // Handed over in store at the sale: PB Points now, by the same new-phone rule as a cash sale.
          status: "ACTIVE",
          staffId: staff.id,
        },
      });
      await takeInstallmentStock(tx, s, staff.id);
      await awardInstallmentPoints(tx, s.id, staff.id);
      await audit({ staffId: staff.id, action: "INSTALLMENT_SALE_CREATED", entityType: "INSTALLMENT", entityId: s.id, recordLabel: `${s.ref} · ${s.phoneModel}`, after: { customer: name, phone, price, imei } }, tx);
      return s;
    });
    createdId = sale.id;
  });
  // Follow-up (25 Nov): after saving, straight back to the Dashboard.
  if (createdId) redirect(`/admin?installment=${createdId}`);
  return res;
}

const SALE_STATUSES = ["PENDING", "APPROVED", "ACTIVE", "COMPLETED", "CANCELLED"];

export async function updateInstallmentSaleAction(_: FormState, f: FormData): Promise<FormState> {
  const staff = await requireStaff();
  return run(async () => {
    const s = await db.installmentSale.findUniqueOrThrow({ where: { id: str(f, "id") } });
    // The Status field was removed from the form (25 Nov) — a sale keeps its status unless one is sent.
    const status = str(f, "status") || s.status;
    if (status !== s.status && (s.status === "RETURNED" || !SALE_STATUSES.includes(status))) throw new Error(s.status === "RETURNED" ? "This sale was returned" : "Choose a status");
    const imei = f.has("imei") ? str(f, "imei").replace(/\s/g, "") || null : s.imei;
    const data: Prisma.InstallmentSaleUncheckedUpdateInput = { ...(status !== s.status ? { status } : {}), ...(f.has("imei") ? { imei } : {}), ...(f.has("notes") ? { notes: optStr(f, "notes") } : {}) };
    // Cost and commission: the owner only, and only from the owner's own form.
    if (staff.role === "SUPER_ADMIN" && f.has("phoneCost")) {
      data.phoneCost = int(f, "phoneCost");
      data.commission = int(f, "commission");
      if ((data.phoneCost ?? 0) < 0 || (data.commission ?? 0) < 0) throw new Error("Amounts can't be negative");
    }
    let points = 0;
    await db.$transaction(async (tx) => {
      await tx.installmentSale.update({ where: { id: s.id }, data });
      // PB Points (v4 §3): given once the phone is handed over; reversed if the sale is then cancelled.
      if (HANDED_OVER.includes(status)) points = await awardInstallmentPoints(tx, s.id, staff.id);
      else if (status === "CANCELLED") {
        points = -(await reverseInstallmentPoints(tx, s.id, staff.id));
        await putBackInstallmentStock(tx, s, staff.id, "Installment sale cancelled");
      }
      if (status !== "CANCELLED") await followInstallmentImei(tx, s, imei, staff.id);
      await audit({ staffId: staff.id, action: "INSTALLMENT_SALE_UPDATED", entityType: "INSTALLMENT", entityId: s.id, recordLabel: s.ref, before: { status: s.status, imei: s.imei, phoneCost: s.phoneCost, commission: s.commission }, after: { ...data, points: points || undefined } }, tx);
    });
    revalidatePath(`/admin/installments/sales/${s.id}`);
    return points > 0 ? `Saved — ${points} PB Points added to the customer's PB Rewards account` : points < 0 ? `Saved — ${-points} PB Points reversed` : "Saved";
  });
}

// ─────────────── Buying a used phone from a seller (master brief §6) ───────────────

export async function createUsedPurchaseAction(_: FormState, f: FormData): Promise<FormState> {
  const staff = await requireStaff();
  let createdId: string | null = null;
  const res = await run(async () => {
    const phone = normalizePhone(str(f, "sellerPhone"));
    const cnic = str(f, "sellerCnic");
    const imei = str(f, "imei").replace(/\s/g, "");
    if (str(f, "sellerName").length < 2) throw new Error("Enter the seller's full name");
    if (!PHONE_RX.test(phone)) throw new Error("Enter a valid mobile number");
    if (!CNIC_RX.test(cnic)) throw new Error("Enter the seller's 13-digit CNIC number");
    if (!str(f, "brand") || !str(f, "model")) throw new Error("Enter the brand and model");
    if (!/^[A-Za-z0-9-]{6,20}$/.test(imei)) throw new Error("Enter the IMEI / serial (dial *#06#)");
    const grade = assertVariantGrade("USED", optStr(f, "grade"))!;
    const agreedPrice = int(f, "agreedPrice");
    if (!agreedPrice || agreedPrice <= 0) throw new Error("Enter the agreed purchase price");
    const addToStock = bool(f, "addToStock");
    const salePrice = int(f, "salePrice");
    if (addToStock && (!salePrice || salePrice <= 0)) throw new Error("Enter the resale price to add it to stock");
    const docs = await collectIdDocuments(f);

    const p = await db.$transaction(async (tx) => {
      await assertImeiFree(tx, imei);
      const count = await tx.usedPhonePurchase.count();
      const seller = await customerForPhone(tx, str(f, "sellerName"), phone);
      const purchase = await tx.usedPhonePurchase.create({
        data: {
          customerId: seller?.id ?? null,
          ref: `PBU-${1001 + count}`,
          sellerName: str(f, "sellerName"),
          sellerPhone: phone,
          sellerCnic: formatCnic(cnic),
          sellerAddress: optStr(f, "sellerAddress"),
          brand: str(f, "brand"),
          model: str(f, "model"),
          imei,
          storage: optStr(f, "storage"),
          color: optStr(f, "color"),
          grade,
          batteryHealth: int(f, "batteryHealth"),
          agreedPrice,
          idConsentAt: new Date(),
          notes: optStr(f, "notes"),
          staffId: staff.id,
        },
      });
      for (const d of docs) await saveAttachment(d.file, { kind: d.kind, usedPurchaseId: purchase.id, uploadedById: staff.id }, tx);
      await audit(
        { staffId: staff.id, action: "USED_PHONE_BOUGHT", entityType: "USED_PURCHASE", entityId: purchase.id, recordLabel: `${purchase.ref} · ${purchase.brand} ${purchase.model}`, after: { seller: purchase.sellerName, cnic: maskCnic(purchase.sellerCnic), imei, grade, agreedPrice } },
        tx,
      );

      if (addToStock) {
        // One physical device = its own used SKU with a single grade, bought at the agreed price.
        const name = `${purchase.brand === "Apple" || purchase.model.toLowerCase().startsWith(purchase.brand.toLowerCase()) ? "" : `${purchase.brand} `}${purchase.model}`.trim();
        let product = await tx.product.findFirst({ where: { type: "PHONE", condition: "USED", name } });
        if (!product) {
          let slug = slugify(`${name}-used`);
          if (await tx.product.findUnique({ where: { slug } })) slug = `${slug}-${Date.now().toString(36)}`;
          product = await tx.product.create({ data: { slug, name, brand: purchase.brand, type: "PHONE", condition: "USED", description: `Lab-checked used ${name}.`, active: true } });
        }
        const codes = await suggestCodes(tx);
        const v = await tx.variant.create({
          data: { productId: product.id, sku: codes.sku, barcode: codes.barcode, imei, storage: purchase.storage, color: purchase.color, grade, batteryHealth: purchase.batteryHealth, price: salePrice!, costPrice: agreedPrice, stockQty: 0, lowStockThreshold: 0, warrantyInfo: USED_WARRANTY },
        });
        await receiveStock(tx, { variantId: v.id, qty: 1, unitCost: agreedPrice, staffId: staff.id, reference: purchase.ref, notes: "Bought from seller" });
        await tx.usedPhonePurchase.update({ where: { id: purchase.id }, data: { variantId: v.id } });
        await audit({ staffId: staff.id, action: "USED_PHONE_ADDED_TO_STOCK", entityType: "VARIANT", entityId: v.id, recordLabel: `${product.name} / ${v.sku}`, after: { grade, price: salePrice, costPrice: agreedPrice, from: purchase.ref } }, tx);
      }
      return purchase;
    });
    createdId = p.id;
  });
  if (createdId) redirect(`/admin/used-phones/${createdId}?created=1`);
  return res;
}
