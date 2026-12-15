"use client";

import { useWorkspace } from "@/components/app/workspace-context";
import { RuleEditor } from "@/components/automations/rule-editor";
import { NoAccess } from "@/components/settings/no-access";

export default function NewRulePage() {
  const { can } = useWorkspace();
  if (!can("campaigns:edit")) return <NoAccess what="automation rules" />;
  return <RuleEditor rule={null} />;
}
