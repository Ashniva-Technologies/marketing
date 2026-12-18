"use client";

import { useParams } from "next/navigation";
import { PublicDashboardView } from "@/components/studio/public-view";

/** A dashboard shared by link. No sign-in; a password if the owner set one. */
export default function SharedDashboardPage() {
  const { token } = useParams<{ token: string }>();
  return <PublicDashboardView token={token} />;
}
