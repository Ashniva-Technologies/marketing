"use client";

import { useParams } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";

/** The onboarding link on an agency's portal domain (proxy.ts rewrites /onboard/<token> here). */
export default function PortalOnboardPage() {
  const { token } = useParams<{ token: string }>();
  return <OnboardingWizard token={token} />;
}
