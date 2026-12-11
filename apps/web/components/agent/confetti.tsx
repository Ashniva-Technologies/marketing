"use client";

import { motion, useReducedMotion } from "motion/react";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--tara-face)"];

/** A one-time confetti burst over its (position: relative) parent. Nothing renders under reduced motion. */
export function Confetti({ pieces = 22 }: { pieces?: number }) {
  const reduce = useReducedMotion();
  if (reduce) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden data-testid="confetti">
      {Array.from({ length: pieces }, (_, i) => (
        <motion.span
          key={i}
          className="absolute top-0 block h-3.5 w-[9px] rounded-[2px]"
          style={{ left: `${4 + ((i * 4.4) % 92)}%`, background: COLORS[i % COLORS.length] }}
          initial={{ y: -30, rotate: 0, opacity: 1 }}
          animate={{ y: 340 + (i % 4) * 30, rotate: 360 + (i % 5) * 70, opacity: 0, x: ((i % 3) - 1) * 24 }}
          transition={{ duration: 1.6 + (i % 5) * 0.25, delay: (i % 7) * 0.08, ease: "easeIn" }}
        />
      ))}
    </div>
  );
}
