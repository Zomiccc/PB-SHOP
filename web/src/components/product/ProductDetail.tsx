"use client";

import dynamic from "next/dynamic";
import { phoneTierPoints, spendPoints, type PointsRules } from "@/lib/points-rules";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { isDevice, type ProductDTO } from "@/lib/catalog";
import { BRAND, USED_GRADES, accessoryLabel } from "@/lib/constants";
import { cn, percentOff, pkr } from "@/lib/format";
import { useCart } from "@/store/cart";
import { useRouter } from "next/navigation";
import { ProductArt } from "./ProductArt";
import type { FinancingConfig } from "@/lib/finance";
import { Icon } from "../ui/Icon";

const ProductViewer = dynamic(() => import("../three/ProductViewer"), {
  ssr: false,
  loading: () => <div className="aspect-square animate-pulse rounded-[var(--radius-card)] bg-navy-900" />,
});

export function ProductDetail({ product, pointsRules, financing, installment, initialVariantId }: { product: ProductDTO; pointsRules: PointsRules; financing: FinancingConfig; /** The phone's own hand-typed plans, when listed in Admin → Installments. */ installment?: { id: string; monthly: number } | null; initialVariantId?: string }) {
  const router = useRouter();
  const add = useCart((s) => s.add);
  // Phones and tablets share device features (3D viewer, installments, grades).
  const isPhone = isDevice(product.type);
  const used = product.condition === "USED";
  // Brand-new devices show their real photos only (client request, 12 Oct 2026); the 3D viewer stays for used ones.
  const has3d = isPhone && used;
  const [variantId, setVariantId] = useState(
    () => (product.variants.find((v) => v.id === initialVariantId) ?? product.variants.find((v) => v.stockQty > 0) ?? product.variants[0])?.id,
  );
  const variant = product.variants.find((v) => v.id === variantId) ?? product.variants[0];
  const [qty, setQty] = useState(1);
  const [view, setView] = useState<"3d" | "photos">(has3d && !product.variants.some((v) => v.photos.length) ? "3d" : "photos");
  const [added, setAdded] = useState(false);

  const storages = useMemo(() => [...new Set(product.variants.map((v) => v.storage).filter(Boolean))] as string[], [product.variants]);
  const colors = useMemo(() => [...new Map(product.variants.filter((v) => v.color).map((v) => [v.color, v])).values()], [product.variants]);

  const pick = (by: { storage?: string | null; color?: string | null }) => {
    const storage = by.storage !== undefined ? by.storage : variant.storage;
    const color = by.color !== undefined ? by.color : variant.color;
    const exact = product.variants.find((v) => v.storage === storage && v.color === color);
    const fallback = product.variants.find((v) => (by.storage !== undefined ? v.storage === storage : v.color === color));
    const next = exact ?? fallback;
    if (next) {
      setVariantId(next.id);
      setQty(1);
    }
  };

  // Used phones show their own six-side photos (Nov 2026); everything else the picked colour's photo, then every product
  // photo. All of them can be clicked, swiped or stepped through with the arrows (Dec 2026).
  const slides = useMemo(() => {
    if (used && variant.photos.length) return variant.photos.map((g) => ({ url: g.url, label: g.label }));
    const urls = [...new Set([variant.imageUrl, ...product.images].filter((u): u is string => !!u))];
    return urls.map((url, i) => ({ url, label: `Photo ${i + 1}` }));
  }, [used, variant.photos, variant.imageUrl, product.images]);
  const [pickedPhoto, setPickedPhoto] = useState<string | null>(null);
  const current = Math.max(0, slides.findIndex((s) => s.url === pickedPhoto));
  const photo = slides[current]?.url ?? null;
  // Keep the shown photo's thumbnail in sight when the arrows or a swipe move past the edge of the strip.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current, thumb = el?.children[current] as HTMLElement | undefined;
    if (!el || !thumb) return;
    const a = el.getBoundingClientRect(), b = thumb.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right) el.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2);
  }, [current, photo]);
  const step = (d: number) => slides.length > 1 && setPickedPhoto(slides[(current + d + slides.length) % slides.length].url);
  const touchX = useRef<number | null>(null);
  // Specifications: what's on the spec sheet, plus the basics we always know.
  const specRows = useMemo(() => {
    const rows: [string, string][] = Object.entries(product.specs);
    const has = (k: string) => rows.some(([x]) => x.toLowerCase() === k.toLowerCase() || (k === "Colour" && x.toLowerCase() === "color"));
    const add = (k: string, v: string | null | undefined) => v && !has(k) && rows.push([k, v]);
    add("Brand", product.brand);
    add("Category", isPhone ? (used ? "Used phone" : "New phone") : product.type === "TABLET" ? "Tablet" : accessoryLabel(product.accessoryType));
    add("Storage", variant.storage);
    add("RAM", variant.ram);
    add("Colour", variant.color);
    if (used) add("Battery health", variant.batteryHealth != null ? `${variant.batteryHealth}%` : null);
    add("Warranty", variant.warrantyInfo);
    return rows;
  }, [product, variant, isPhone, used]);
  // This colour has no photo of its own while others do: say so rather than pass another colour off as it.
  const otherColourShown = Boolean(variant.color && !variant.imageUrl && photo && product.variants.some((v) => v.imageUrl));
  const price = variant.salePrice ?? variant.price;
  const out = variant.stockQty <= 0;
  const low = !out && variant.stockQty <= Math.max(variant.lowStockThreshold, 2);
  // Standard PB Points criteria (v4 §3): phones by price tier; accessories 1 point per Rs 100; tablets none.
  const points = product.type === "PHONE" ? phoneTierPoints(price, pointsRules.phoneTiers) * qty : product.type === "ACCESSORY" ? spendPoints(price * qty, pointsRules.rupeesPerPoint) : 0;
  const label = [variant.storage, variant.ram ? `${variant.ram} RAM` : null, variant.color, variant.grade ? `Grade ${variant.grade}` : null].filter(Boolean).join(" · ") || "Standard";

  // WhatsApp "make an offer" message with this exact phone (the page link is added when tapped).
  const offerLink = (origin: string) =>
    `https://wa.me/${BRAND.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(
      [`Assalam o Alaikum PB Mobiles, I'd like to make an offer on:`, `${product.name}${used ? " (Used)" : ""} — ${label}`, `Listed at ${pkr(price)} · SKU ${variant.sku}`, origin ? `${origin}/product/${product.slug}${used ? `?v=${variant.id}` : ""}` : ""].filter(Boolean).join("\n"),
    )}`;

  const toCart = (buyNow = false) => {
    add({
      variantId: variant.id,
      slug: product.slug,
      name: product.name + (product.condition === "USED" ? " (Used)" : ""),
      variantLabel: label,
      sku: variant.sku,
      price,
      wasPrice: variant.salePrice != null ? variant.price : null,
      qty,
      maxQty: variant.stockQty,
      colorHex: variant.colorHex ?? product.finishHex,
      kind: product.type as "PHONE" | "TABLET" | "ACCESSORY",
      accessoryType: product.accessoryType,
    });
    if (buyNow) {
      useCart.getState().setOpen(false);
      router.push("/checkout");
    } else {
      setAdded(true);
      setTimeout(() => setAdded(false), 1800);
    }
  };

  return (
    <div className="container-pb grid grid-cols-1 gap-10 pb-20 pt-8 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
      {/* Gallery / 3D */}
      <div className="w-full min-w-0 max-w-full lg:sticky lg:top-[calc(var(--header-h)+1.5rem)] lg:self-start">
        {has3d && (
          <div className="mb-4 inline-flex rounded-full bg-card p-1 shadow-[var(--shadow-card)]" role="tablist">
            {(["3d", "photos"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn("rounded-full px-4 py-2 text-sm font-medium transition", view === v ? "bg-navy-950 text-white" : "text-muted hover:text-ink")}
              >
                {v === "3d" ? "3D view" : "Gallery"}
              </button>
            ))}
          </div>
        )}
        {view === "3d" && has3d ? (
          <ProductViewer color={variant.colorHex ?? product.finishHex ?? "#1c3552"} modelUrl={product.model3dUrl} textures={product.model3dTextures} sketchfabUid={product.sketchfabUid} name={product.name} brand={product.brand} type={product.type} />
        ) : (
          <div className="grid w-full min-w-0 max-w-full grid-cols-1 gap-3">
            <div className="relative aspect-square overflow-hidden rounded-[var(--radius-card)] bg-gradient-to-b from-card to-cream-200">
              {photo ? (
                // The picked colour's own photo when there is one (client request); otherwise the main photo.
                <motion.img
                  key={photo}
                  src={photo}
                  alt={[product.name, variant.color, slides.length > 1 ? `photo ${current + 1} of ${slides.length}` : null].filter(Boolean).join(" — ")}
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.25 }}
                  onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
                  onTouchEnd={(e) => {
                    const dx = e.changedTouches[0].clientX - (touchX.current ?? e.changedTouches[0].clientX);
                    if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
                    touchX.current = null;
                  }}
                  className="h-full w-full touch-pan-y select-none object-contain p-8"
                  draggable={false}
                />
              ) : (
                <motion.div key={variant.id} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="absolute inset-10">
                  <ProductArt kind={product.type} accessoryType={product.accessoryType} colorHex={variant.colorHex ?? product.finishHex} brand={product.brand} name={product.name} />
                </motion.div>
              )}
            </div>
            {otherColourShown && <p className="-mt-1 text-center text-xs text-muted">Photo shows another colour — {variant.color} looks different.</p>}
            {slides.length > 1 && (
              <div className="flex w-full min-w-0 items-center gap-2">
                <button type="button" onClick={() => step(-1)} aria-label="Previous photo" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-card ring-1 ring-ink/10 hover:ring-gold/60">
                  <Icon name="arrow-right" className="h-4 w-4 rotate-180" />
                </button>
                <div ref={strip} className="flex min-w-0 flex-1 snap-x scroll-px-0.5 gap-2 overflow-x-auto p-0.5 pb-1">
                  {slides.map((g, i) => (
                    <button key={g.url} type="button" onClick={() => setPickedPhoto(g.url)} aria-label={g.label} aria-pressed={i === current} className={cn("w-16 shrink-0 snap-start overflow-hidden rounded-xl bg-card p-1 ring-1 transition sm:w-20", i === current ? "ring-2 ring-gold" : "ring-ink/10 hover:ring-ink/30")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={g.url} alt="" className="aspect-square w-full object-contain" />
                      {used && <span className="block truncate text-[0.6rem] text-muted">{g.label}</span>}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => step(1)} aria-label="Next photo" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-card ring-1 ring-ink/10 hover:ring-gold/60">
                  <Icon name="arrow-right" className="h-4 w-4" />
                </button>
              </div>
            )}
            {slides.length > 1 && <p className="-mt-1 text-center text-xs text-muted">Photo {current + 1} of {slides.length} — swipe or tap to see every angle</p>}
          </div>
        )}
      </div>

      {/* Buy box */}
      <div>
        <nav aria-label="Breadcrumb" className="mb-4 font-mono text-[0.65rem] uppercase tracking-[0.18em] text-muted">
          <Link href="/" className="hover:text-ink">Home</Link> /{" "}
          <Link href={product.type === "TABLET" ? "/tablets" : isPhone ? (used ? "/used-phones" : "/new-phones") : "/accessories"} className="hover:text-ink">
            {product.type === "TABLET" ? "Tablets" : isPhone ? (used ? "Used phones" : "New phones") : "Accessories"}
          </Link>
        </nav>
        <p className="font-mono text-xs uppercase tracking-[0.22em] text-blue">{product.brand}</p>
        <h1 className="display mt-2 text-4xl md:text-6xl">{product.name}</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", product.condition === "USED" ? "bg-gold/20 text-gold-soft" : "bg-blue/10 text-blue")}>
            {isPhone ? (used ? `Used · Grade ${variant.grade ?? "—"}` : "Brand new") : accessoryLabel(product.accessoryType)}
          </span>
        </div>
        <p className="mt-5 text-lg text-muted">{product.description}</p>
        {specRows.length > 0 && (
          <div className="mt-6">
            <h2 className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Specifications</h2>
            <dl className="mt-2 divide-y divide-ink/10 overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-card)]">
              {specRows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[120px_1fr] gap-4 px-4 py-2.5 text-sm">
                  <dt className="text-muted">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        <div className="mt-6 flex items-end gap-3">
          <p className="display text-4xl text-ink">{pkr(price)}</p>
          {variant.salePrice != null && (
            <>
              <p className="pb-1 text-lg text-muted line-through">{pkr(variant.price)}</p>
              <span className="mb-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-400">{percentOff(variant.salePrice, variant.price)}% off</span>
            </>
          )}
        </div>
        <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">SKU {variant.sku}</p>
        {used && variant.warrantyInfo && (
          <p className={cn("mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold", /^no /i.test(variant.warrantyInfo) ? "bg-white/10 text-muted" : "bg-emerald-500/15 text-emerald-300")}>
            <Icon name="shield" className="h-3.5 w-3.5" /> {variant.warrantyInfo}
          </p>
        )}

        {/* Variant pickers */}
        {used && product.variants.length > 1 && (
          <fieldset className="mt-8">
            <legend className="label">Choose a device — each is individually graded</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {product.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setVariantId(v.id);
                    setQty(1);
                  }}
                  aria-pressed={variant.id === v.id}
                  disabled={v.stockQty <= 0}
                  className={cn(
                    "rounded-xl border p-3 text-left text-sm transition disabled:opacity-40",
                    variant.id === v.id ? "border-gold bg-gold/10 ring-1 ring-gold" : "border-ink/15 bg-card hover:border-ink/40",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <b>Grade {v.grade ?? "—"}</b>
                    <span className="font-semibold">{pkr(v.salePrice ?? v.price)}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {[v.storage, v.color, v.batteryHealth != null ? `Battery ${v.batteryHealth}%` : null].filter(Boolean).join(" · ")}
                    {v.stockQty <= 0 ? " · sold" : ""}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {!used && storages.length > 0 && (
          <fieldset className="mt-8">
            <legend className="label">Storage</legend>
            <div className="flex flex-wrap gap-2">
              {storages.map((s) => {
                const v = product.variants.find((x) => x.storage === s);
                return (
                  <button
                    key={s}
                    onClick={() => pick({ storage: s })}
                    aria-pressed={variant.storage === s}
                    className={cn(
                      "rounded-xl border px-4 py-3 text-left text-sm transition",
                      variant.storage === s ? "border-gold bg-gold text-[#120d02]" : "border-ink/15 bg-card hover:border-ink/40",
                    )}
                  >
                    <span className="block font-semibold">{s}</span>
                    {v && <span className={cn("text-xs", variant.storage === s ? "text-white/60" : "text-muted")}>{pkr(v.salePrice ?? v.price)}</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        {!used && colors.length > 0 && (
          <fieldset className="mt-6">
            <legend className="label">Colour — {variant.color}</legend>
            <div className="flex flex-wrap gap-3">
              {colors.map((c) => (
                <button
                  key={c.color}
                  onClick={() => pick({ color: c.color })}
                  aria-label={c.color ?? ""}
                  aria-pressed={variant.color === c.color}
                  title={c.color ?? ""}
                  className={cn("h-10 w-10 rounded-full ring-1 ring-black/10 transition", variant.color === c.color && "ring-2 ring-blue ring-offset-4 ring-offset-cream")}
                  style={{ background: c.colorHex ?? "#ccc" }}
                />
              ))}
            </div>
          </fieldset>
        )}

        {/* Used-device condition panel */}
        {product.condition === "USED" && (
          <div className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-ink/10">
            <Info label="Condition grade" value={variant.grade ? `Grade ${variant.grade}` : "—"} hint={variant.grade ? USED_GRADES[variant.grade as keyof typeof USED_GRADES] : undefined} />
            <Info label="Battery health" value={variant.batteryHealth != null ? `${variant.batteryHealth}%` : "Not reported"} hint={variant.batteryHealth != null ? undefined : "Shown where the device reports it"} />
            <Info label="Warranty" value={variant.warrantyInfo ?? "—"} />
            <Info label="Returns" value={variant.returnInfo ?? "—"} />
            {variant.conditionNotes && (
              <div className="col-span-2 bg-card p-4">
                <p className="label !mb-1">Lab notes</p>
                <p className="text-sm">{variant.conditionNotes}</p>
              </div>
            )}
          </div>
        )}

        {/* Stock + quantity + actions */}
        <div className="mt-8 flex items-center gap-3 text-sm">
          <span className={cn("h-2.5 w-2.5 rounded-full", out ? "bg-muted" : low ? "bg-gold" : "bg-emerald-500")} />
          <span className="font-medium">{out ? "Out of stock" : low ? `Only ${variant.stockQty} left in stock` : "In stock — ready to ship or collect"}</span>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <div className="flex items-center rounded-xl border border-ink/15 bg-card">
            <button aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty((q) => q - 1)} className="grid h-[52px] w-12 place-items-center disabled:opacity-30">
              <Icon name="minus" className="h-4 w-4" />
            </button>
            <span className="w-8 text-center font-semibold" aria-live="polite">{qty}</span>
            <button aria-label="Increase quantity" disabled={out || qty >= variant.stockQty} onClick={() => setQty((q) => q + 1)} className="grid h-[52px] w-12 place-items-center disabled:opacity-30">
              <Icon name="plus" className="h-4 w-4" />
            </button>
          </div>
          <button disabled={out} onClick={() => toCart(false)} className="btn btn-primary flex-1 disabled:cursor-not-allowed disabled:opacity-40">
            {added ? (
              <>
                <Icon name="check" className="h-4 w-4" /> Added to bag
              </>
            ) : (
              <>
                <Icon name="bag" className="h-4 w-4" /> Add to bag
              </>
            )}
          </button>
          <button disabled={out} onClick={() => toCart(true)} className="btn btn-red flex-1 disabled:cursor-not-allowed disabled:opacity-40">
            Buy now
          </button>
        </div>
        {/* "Negotiable? Make an offer" (Nov 2026): straight to the shop's WhatsApp with this exact phone in the message. */}
        {isPhone && !out && (
          <div className="mt-3">
            <a
              href={offerLink("")}
              onClick={(e) => {
                e.currentTarget.href = offerLink(window.location.origin);
              }}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-gold/70 bg-gold/5 px-4 py-3.5 font-semibold text-gold transition hover:bg-gold/15"
            >
              <WhatsAppGlyph className="h-5 w-5" /> Negotiable? Make an offer
            </a>
            <p className="mt-1.5 text-center text-xs text-muted">WhatsApp par seedha chat khulegi</p>
          </div>
        )}
        {out && (
          <Link href={`/contact?subject=${encodeURIComponent(`Notify me: ${product.name}`)}`} className="mt-3 inline-block text-sm text-blue hover:underline">
            Ask us when it&apos;s back in stock →
          </Link>
        )}

        {/* Used phones are not sold on installments (Nov 2026). */}
        {isPhone && !used && (() => {
          // Only the phone's own hand-typed plans (Dec 2026) — no formula estimate for phones without a listing.
          if (!installment || !financing.enabled) return null;
          const low = { perInstallment: installment.monthly };
          return (
            <Link
              href={`/installments?plan=${installment.id}#calculator`}
              className="group mt-6 flex items-center justify-between gap-3 rounded-2xl bg-card p-4 shadow-[var(--shadow-card)] ring-1 ring-gold/25 transition hover:ring-gold/60"
            >
              <span>
                <span className="block text-xs text-muted">Or pay in installments (in store, with your CNIC)</span>
                <span className="font-semibold">From <b className="text-gold">{pkr(low.perInstallment)}</b>/{financing.period === "WEEKLY" ? "week" : "month"}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-gold px-3 py-1.5 text-xs font-semibold text-[#120d02]">Calculate <Icon name="arrow-right" className="h-3.5 w-3.5" /></span>
            </Link>
          );
        })()}

        <ul className="mt-8 space-y-3 border-t border-ink/10 pt-6 text-sm">
          {points > 0 && <li className="flex gap-3"><Icon name="gift" className="h-5 w-5 shrink-0 text-gold" /> Earn <b>{points} PB Points</b> with this purchase.</li>}
          <li className="flex gap-3"><Icon name="card" className="h-5 w-5 shrink-0 text-gold" /> Pay by mobile wallet, bank account or card — secure Pakistani gateway.</li>
          <li className="flex gap-3"><Icon name="truck" className="h-5 w-5 shrink-0 text-gold" /> Home delivery or collect in store.</li>
        </ul>

      </div>
    </div>
  );
}

function Info({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-card p-4">
      <p className="label !mb-1">{label}</p>
      <p className="text-sm font-semibold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91A9.85 9.85 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.22 8.22 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24a8.2 8.2 0 0 1 8.24 8.25c0 4.54-3.7 8.24-8.24 8.24Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.16.04-.31-.02-.43-.06-.13-.56-1.35-.77-1.85-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.24 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.29Z" />
    </svg>
  );
}
