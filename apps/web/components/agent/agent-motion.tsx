"use client";

import { MotionConfig } from "motion/react";

/** Spring defaults for Ashniva's screens; motion follows the OS "reduce motion" setting (CSS keyframes stop too, see globals.css). */
export function AgentMotion({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 380, damping: 30 }}>
      {children}
    </MotionConfig>
  );
}
