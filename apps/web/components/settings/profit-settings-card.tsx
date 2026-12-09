"use client";

import type { ProfitSettingsDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { SettingsCard } from "@/components/settings/settings-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";
import { qk2, useProfitSettings } from "@/lib/queries";

/** The share of each sale left after what the product costs. It turns ROAS into real profit and break-even. */
export function ProfitSettingsCard() {
  const { workspace, can } = useWorkspace();
  const settings = useProfitSettings(workspace.id);
  const queryClient = useQueryClient();
  const canEdit = can("workspaces:manage");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  // Fill the field when the saved value arrives or changes, during render rather than in an effect.
  const [shown, setShown] = useState<typeof settings.data>(undefined);
  if (settings.data && settings.data !== shown) {
    setShown(settings.data);
    setValue(settings.data.marginPct == null ? "" : String(settings.data.marginPct));
  }

  const parsed = value.trim() === "" ? null : Number(value);
  const invalid = parsed != null && (!Number.isFinite(parsed) || parsed < 1 || parsed > 100);
  const dirty = settings.data != null && parsed !== settings.data.marginPct;

  async function save() {
    setBusy(true);
    try {
      const saved = await api<ProfitSettingsDTO>(`/workspaces/${workspace.id}/profit-settings`, { method: "PUT", body: { marginPct: parsed } });
      queryClient.setQueryData(qk2.profitSettings(workspace.id), saved);
      toast.success(saved.marginPct == null ? "Margin cleared" : "Margin saved");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard
      title="Profit margin"
      description="ROAS says how much revenue each rupee of ads brought, not whether you made money. Tell us how much of each sale you keep after what the product costs, and the dashboard, summaries and to-do list show real profit and your break-even ROAS."
      footer={canEdit && <Button size="sm" onClick={save} loading={busy} disabled={invalid || !dirty}>Save</Button>}
    >
      {!settings.data ? (
        <div role="status" aria-busy="true" aria-label="Loading" className="max-w-xs space-y-2"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-10 rounded-lg" /></div>
      ) : (
        <div className="max-w-xs">
          <FormField id="margin" label="Margin (%)" error={invalid ? { message: "Enter a number between 1 and 100" } : undefined} hint="Sell for ₹1,000, product costs ₹600: your margin is 40%. Leave empty to turn profit off.">
            <Input id="margin" inputMode="decimal" value={value} disabled={!canEdit} onChange={(e) => setValue(e.target.value)} placeholder="40" />
          </FormField>
        </div>
      )}
    </SettingsCard>
  );
}
