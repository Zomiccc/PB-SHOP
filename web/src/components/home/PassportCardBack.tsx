"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";
import { BRAND } from "@/lib/constants";

/**
 * Back of the PB Rewards card — "Signature edition" artwork (Dec 2026): black field with the red / blue sweep on the
 * right (photo background /brand/card-back.webp, text removed), horizontal PB Mobiles logo, "— SHOW THIS CARD AT
 * THE COUNTER", a white barcode panel with the customer's unique ID (PBM-0001…, inserted per customer — never baked
 * into the artwork), a hairline rule, and the bottom line with the website. Same back on screen and in print; it
 * never shows points.
 */
export function PassportCardBack({ number = "PBM-0000", className = "" }: { number?: string; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    // Bars only (the ID is printed as text below), stretched to fill the panel like the reference. Code 128
    // reads by relative bar widths, so scaling the whole barcode keeps it scannable.
    JsBarcode(el, number, { format: "CODE128", height: 100, width: 3, margin: 0, displayValue: false, background: "#ffffff", lineColor: "#000000" });
    const w = el.getAttribute("width");
    const h = el.getAttribute("height");
    if (w && h) {
      el.setAttribute("viewBox", `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
      el.removeAttribute("width");
      el.removeAttribute("height");
    }
  }, [number]);

  return (
    <div className={`print-exact @container relative aspect-[1.586] w-full overflow-hidden rounded-[4.5cqw] bg-[#05090f] text-white shadow-[0_40px_80px_-30px_rgba(0,0,0,.9),0_0_40px_-14px_rgba(215,25,32,.4)] ${className}`}>
      <Image src="/brand/card-back.webp" alt="" fill sizes="(min-width: 640px) 460px, 100vw" className="object-cover" />
      <Image src="/brand/pb-logo-2026-horizontal.webp" alt="PB Mobiles & Repairing Lab" width={1014} height={220} className="absolute left-[6.5%] top-[7.2%] h-auto w-[42%] drop-shadow-[0_2px_6px_rgba(0,0,0,.7)]" />
      <p className="absolute left-[6%] top-[31.4%] flex items-center gap-[2.2cqw] whitespace-nowrap text-[2.75cqw] font-bold uppercase leading-none tracking-[0.08em] text-[#e2bd6a]">
        <span aria-hidden className="h-[0.25cqw] w-[3.6cqw] shrink-0 bg-[#e2bd6a]" /> Show this card at the counter
      </p>
      <div className="absolute left-[6%] top-[39.8%] flex h-[31.4%] w-[67.5%] flex-col items-center rounded-[1.6cqw] bg-white px-[8%] pb-[2cqw] pt-[2.6cqw]">
        <svg ref={svg} className="block min-h-0 w-full flex-1" preserveAspectRatio="none" role="img" aria-label={`Barcode ${number}`} />
        <p className="mt-[1.6cqw] text-[2.75cqw] font-bold leading-none tracking-[0.12em] text-[#111827]">{number}</p>
      </div>
      <p className="absolute left-[6%] top-[82.6%] w-[42%] text-[2.4cqw] leading-[1.45] text-white/85">Earn points on devices, repairs and accessories.</p>
      <p className="absolute right-[6%] top-[85.4%] text-[2.9cqw] font-bold leading-none text-[#e2bd6a]">{BRAND.cardWebsite}</p>
    </div>
  );
}
