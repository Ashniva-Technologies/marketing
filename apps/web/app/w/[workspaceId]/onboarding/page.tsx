"use client";

import { PageHeader } from "@/components/app/page-header";
import { useWorkspace } from "@/components/app/workspace-context";
import { OnboardingAdmin } from "@/components/onboarding/onboarding-admin";
import { NoAccess } from "@/components/settings/no-access";

/** Client onboarding: add clients, send them one link, and follow each client's checklist. */
export default function OnboardingPage() {
  const { can } = useWorkspace();
  return (
    <div className="space-y-6">
      <PageHeader title="Client onboarding" description="Add a client, send one branded link, and see what each client still has to do." />
      {can("workspaces:manage") ? <OnboardingAdmin /> : <NoAccess what="client onboarding" />}
    </div>
  );
}
