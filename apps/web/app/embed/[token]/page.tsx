"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PublicDashboardView } from "@/components/studio/public-view";

function Embedded() {
  const { token } = useParams<{ token: string }>();
  const q = useSearchParams();
  return <PublicDashboardView token={token} embed initialPageId={q.get("page") ?? undefined} hideFilters={q.get("hideFilters") === "1"} />;
}

/** A dashboard inside someone else's page (iframe). Only the sites the owner listed may frame it (see proxy.ts). `?page=<id>` opens a page, `?hideFilters=1` hides the filter bar. */
export default function EmbeddedDashboardPage() {
  return <Suspense><Embedded /></Suspense>;
}
