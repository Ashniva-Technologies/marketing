"use client";

import { useParams } from "next/navigation";
import { PublicDashboardView } from "@/components/studio/public-view";

/** A dashboard inside someone else's page (iframe). Only the sites the owner listed may frame it (see proxy.ts). */
export default function EmbeddedDashboardPage() {
  const { token } = useParams<{ token: string }>();
  return <PublicDashboardView token={token} embed />;
}
