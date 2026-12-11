"use client";

import { Suspense } from "react";
import { AgentWorkspace } from "@/components/agent/agent-workspace";

/** AI Campaign Agent ("Ashniva"): brief → questions → plan → build → review → launch. ?run=<id> reopens a run. */
export default function AgentPage() {
  return (
    <Suspense>
      <AgentWorkspace />
    </Suspense>
  );
}
