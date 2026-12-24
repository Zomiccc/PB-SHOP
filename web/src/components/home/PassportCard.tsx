"use client";

import Image from "next/image";
import { useRef } from "react";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";

/**
 * Front of the PB Rewards card — "Signature edition" artwork from the client (Dec 2026): black field with the blue and
 * red silk sweep on the right (a photo background, /brand/card-front.webp, with all text removed), the stacked
 * PB Mobiles logo, "— PB REWARDS", the points in large white type with "POINTS" in gold, a hairline rule, and the
 * member line with the unique ID. Text is drawn live on top so each customer gets their own points, name and ID.
 *
 * Two rendering states (V2 §4):
 *  - `digital` (default): the portal card — shows the customer's live points balance (or a labelled sample).
 *  - `print`: the physical / downloaded card — never shows points, so it stays a clean reusable card.
 * `expires` is only passed to the digital card when the owner turns that on; the printed card never shows it.
 */
export function PassportCard({ name, number, points, expires, still = false, mode = "digital" }: { name?: string; number?: string; points?: number; expires?: string | null; still?: boolean; mode?: "digital" | "print" }) {
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);
  const rx = useSpring(useTransform(my, [0, 1], [12, -12]), { stiffness: 160, damping: 16 });
  const ry = useSpring(useTransform(mx, [0, 1], [-16, 16]), { stiffness: 160, damping: 16 });
  const glareX = useTransform(mx, [0, 1], ["0%", "100%"]);
  const glareY = useTransform(my, [0, 1], ["0%", "100%"]);
  const glare = useTransform([glareX, glareY], ([x, y]) => `radial-gradient(circle at ${x} ${y}, rgba(255,255,255,.22), transparent 45%)`);
  const print = mode === "print";
  const sample = !print && points == null;
  const shown = (points ?? 1250).toLocaleString("en-PK");

  return (
    <div
      ref={ref}
      style={{ perspective: 1100 }}
      className={still ? "@container w-full" : "@container mx-auto w-full max-w-[460px] touch-pan-y"}
      onPointerMove={(e) => {
        if (still || e.pointerType !== "mouse") return;
        const r = ref.current!.getBoundingClientRect();
        mx.set((e.clientX - r.left) / r.width);
        my.set((e.clientY - r.top) / r.height);
      }}
      onPointerLeave={() => {
        mx.set(0.5);
        my.set(0.5);
      }}
    >
      <motion.div
        style={{ rotateX: rx, rotateY: ry, transformStyle: "preserve-3d" }}
        {...(still ? {} : { initial: { rotateZ: -6, y: 30, opacity: 0 }, whileInView: { rotateZ: -3, y: 0, opacity: 1 } })}
        viewport={{ once: true }}
        transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }}
        aria-label={print ? "PB Rewards card" : sample ? "Sample PB Rewards card" : `PB Rewards card — ${shown} points`}
        role="img"
        className="print-exact relative aspect-[1.586] overflow-hidden rounded-[4.5cqw] bg-[#05090f] text-white shadow-[0_40px_80px_-30px_rgba(0,0,0,.9),0_0_40px_-14px_rgba(0,119,217,.45)]"
      >
        <Image src="/brand/card-front.webp" alt="" fill sizes="(min-width: 640px) 460px, 100vw" className="object-cover" />
        {!still && <motion.div aria-hidden className="pointer-events-none absolute inset-0 mix-blend-overlay" style={{ background: glare }} />}

        <div className="absolute inset-0" style={{ transform: still ? undefined : "translateZ(40px)" }}>
          <Image src="/brand/pb-logo-2026.webp" alt="" width={976} height={683} className="absolute left-[5.5%] top-[6.5%] h-auto w-[31%] drop-shadow-[0_3px_8px_rgba(0,0,0,.7)]" />
          {sample && <span className="absolute left-[70.5%] top-[12.6%] text-[1.6cqw] font-medium uppercase tracking-[0.22em] text-white/70">Sample</span>}

          {/* — PB REWARDS */}
          <p className="absolute left-[6%] top-[48.6%] flex items-center gap-[2.2cqw] text-[2.75cqw] font-bold uppercase leading-none tracking-[0.14em] text-[#e2bd6a]">
            <span aria-hidden className="h-[0.25cqw] w-[3.6cqw] bg-[#e2bd6a]" /> PB Rewards
          </p>

          {/* Live points balance — digital card only (never printed). The printed card shows the member's name here. */}
          {print ? (
            name && <p className="absolute left-[5.5%] top-[60%] max-w-[60%] truncate text-[6cqw] font-bold leading-none tracking-[-0.01em] text-white">{name}</p>
          ) : (
            <p className="absolute left-[5.2%] top-[57.5%] flex items-baseline gap-[2.6cqw] leading-none">
              <span className="text-[12.8cqw] font-bold tracking-[-0.035em] text-white drop-shadow-[0_2px_6px_rgba(0,0,0,.5)]">{shown}</span>
              <span className="text-[2.3cqw] font-medium uppercase tracking-[0.12em] text-[#e2bd6a]">Points</span>
            </p>
          )}

          {/* Member line + unique ID, below the rule that is part of the artwork */}
          <p className="absolute left-[6%] top-[86.6%] max-w-[52%] truncate text-[2.15cqw] uppercase leading-none tracking-[0.12em] text-white/75">
            {print || !name ? "PB Rewards member" : name}
          </p>
          <div className="absolute right-[6.5%] top-[84.8%] text-right leading-none">
            {expires && !print && <p className="absolute bottom-full right-0 mb-[1cqw] whitespace-nowrap text-[1.7cqw] uppercase tracking-[0.18em] text-[#e2bd6a]">Valid thru {expires}</p>}
            <p className="text-[3.3cqw] font-bold tracking-[0.12em] text-white">{number ?? "PBM-0000"}</p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
