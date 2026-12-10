"use client";

import type { DigestSettingsDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { SettingsCard } from "@/components/settings/settings-card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";
import { qk2, useDigestSettings } from "@/lib/queries";

/** The morning summaries for this workspace: daily, and on Mondays for the week. Each change saves at once. */
export function DigestSettingsCard() {
  const { workspace, can } = useWorkspace();
  const settings = useDigestSettings(workspace.id);
  const queryClient = useQueryClient();
  const canEdit = can("workspaces:manage");

  async function save(patch: Partial<DigestSettingsDTO>) {
    const before = settings.data;
    if (!before) return;
    const next = { ...before, ...patch };
    queryClient.setQueryData(qk2.digestSettings(workspace.id), next);
    try {
      queryClient.setQueryData(qk2.digestSettings(workspace.id), await api<DigestSettingsDTO>(`/workspaces/${workspace.id}/digest-settings`, { method: "PUT", body: next }));
      toast.success("Saved");
    } catch (err) {
      queryClient.setQueryData(qk2.digestSettings(workspace.id), before);
      toastError(err);
    }
  }

  const rows: { key: keyof DigestSettingsDTO; title: string; body: string }[] = [
    { key: "daily", title: "Daily summary", body: "Every morning at 9:00 (workspace time): yesterday's spend, conversions and ROAS, the best campaign and one that needs a look." },
    { key: "weekly", title: "Weekly summary", body: "On Mondays at 9:00, last week against the week before. It replaces that day's daily summary." },
  ];

  return (
    <SettingsCard
      title="Morning summaries"
      description="Sent to owners, admins and managers by email and to your Slack or webhook channels. Nothing is sent for a day or week with no spend. Each person can switch the email off under Notifications."
    >
      {!settings.data ? (
        <div role="status" aria-busy="true" aria-label="Loading" className="-my-3 divide-y">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center justify-between gap-6 py-3.5">
              <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-36" /><Skeleton className="h-3 w-4/5" /></div>
              <Skeleton className="h-6 w-[42px] rounded-full" />
            </div>
          ))}
        </div>
      ) : (
        <ul className="-my-3 divide-y">
          {rows.map((r) => (
            <li key={r.key}>
              <label htmlFor={`digest-${r.key}`} className="flex cursor-pointer items-center justify-between gap-6 py-3.5">
                <span>
                  <span className="block text-sm font-semibold">{r.title}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-relaxed text-muted-foreground">{r.body}</span>
                </span>
                <Switch id={`digest-${r.key}`} checked={settings.data[r.key]} disabled={!canEdit} onCheckedChange={(on) => void save({ [r.key]: on })} />
              </label>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
