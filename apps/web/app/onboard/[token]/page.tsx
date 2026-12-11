"use client";

import { useParams } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";

/** A new client's onboarding, opened from the agency's link (no sign-in). */
export default function OnboardPage() {
  const { token } = useParams<{ token: string }>();
  return <OnboardingWizard token={token} />;
}
