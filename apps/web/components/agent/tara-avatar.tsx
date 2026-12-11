"use client";

import { motion } from "motion/react";
import { useId } from "react";
import { cn } from "@/lib/utils";

export type TaraMood = "idle" | "thinking" | "happy" | "sorry";

const SIZES = { xs: 24, sm: 32, md: 44, lg: 56 } as const;

/**
 * Ashniva, the AI campaign agent: a round peach face that floats and blinks.
 * thinking → eyes look around · happy → ^^ eyes and a big smile · sorry → a small head shake and a soft frown.
 * Decorative by default; pass `label` when the face is the only thing saying who is talking.
 */
export function TaraAvatar({
  mood = "idle",
  size = "md",
  float = true,
  label,
  className,
}: {
  mood?: TaraMood;
  size?: keyof typeof SIZES;
  float?: boolean;
  label?: string;
  className?: string;
}) {
  const px = SIZES[size];
  const gid = useId().replace(/:/g, "");
  return (
    <span className={cn("inline-flex shrink-0", float && "tara-float", className)} data-mood={mood} data-testid="tara-avatar">
      <motion.svg
        key={mood === "sorry" ? "sorry" : "calm"}
        width={px}
        height={px}
        viewBox="0 0 56 56"
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        initial={false}
        animate={mood === "sorry" ? { rotate: [0, -9, 8, -5, 3, 0] } : { rotate: 0 }}
        transition={{ duration: 0.6, ease: "easeInOut" }}
      >
        <defs>
          <linearGradient id={`tara-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--tara-face)" />
            <stop offset="1" stopColor="var(--tara-face-2)" />
          </linearGradient>
        </defs>
        <circle cx="28" cy="28" r="26" fill={`url(#tara-${gid})`} />
        <circle cx="28" cy="28" r="26" fill="none" stroke="var(--primary)" strokeWidth="2" />
        <circle cx="14" cy="32" r="3" fill="var(--tara-cheek)" opacity={mood === "happy" ? 0.95 : 0.7} />
        <circle cx="42" cy="32" r="3" fill="var(--tara-cheek)" opacity={mood === "happy" ? 0.95 : 0.7} />
        <Eyes mood={mood} />
        <Mouth mood={mood} />
      </motion.svg>
    </span>
  );
}

function Eyes({ mood }: { mood: TaraMood }) {
  const ink = "var(--tara-ink)";
  if (mood === "happy") {
    return (
      <g data-eyes="happy" fill="none" stroke={ink} strokeWidth="2.6" strokeLinecap="round">
        <path d="M16.5 26 Q20 21 23.5 26" />
        <path d="M32.5 26 Q36 21 39.5 26" />
      </g>
    );
  }
  return (
    <g data-eyes={mood} className={mood === "thinking" ? "tara-look" : undefined}>
      {mood === "sorry" && (
        <g fill="none" stroke={ink} strokeWidth="1.8" strokeLinecap="round">
          <path d="M16 19.5 L23 18" />
          <path d="M33 18 L40 19.5" />
        </g>
      )}
      <ellipse className="tara-eye" cx="20" cy="25" rx="3.2" ry="4.2" fill={ink} />
      <ellipse className="tara-eye" cx="36" cy="25" rx="3.2" ry="4.2" fill={ink} />
      {mood === "thinking" && <circle cx="21" cy="23.5" r="1" fill="var(--tara-face)" />}
    </g>
  );
}

function Mouth({ mood }: { mood: TaraMood }) {
  const common = { fill: "none", stroke: "var(--tara-ink)", strokeWidth: 2.6, strokeLinecap: "round" as const };
  if (mood === "happy") return <path d="M18 33 Q28 44 38 33" {...common} />;
  if (mood === "sorry") return <path d="M21 38 Q28 33.5 35 38" {...common} />;
  if (mood === "thinking") return <path d="M24 36.5 Q28 35 32 36.5" {...common} />;
  return <path d="M20 34 Q28 41 36 34" {...common} />;
}

/** Three bouncing dots: Ashniva is thinking or typing. */
export function TypingDots({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)} aria-hidden>
      {[0, 0.15, 0.3].map((d) => (
        <span key={d} className="tara-dot size-[7px] rounded-full bg-primary" style={{ animationDelay: `${d}s` }} />
      ))}
    </span>
  );
}
