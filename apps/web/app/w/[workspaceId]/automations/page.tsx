"use client";

import { RULE_TEMPLATES, type RuleDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Bot, Clock, Plus, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { useWorkspace } from "@/components/app/workspace-context";
import { describeAction, describeConditions } from "@/components/automations/rule-text";
import { SuggestionsPanel } from "@/components/automations/suggestions-panel";
import { BudgetOptimizerCard } from "@/components/optimization/budget-optimizer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2, useRules } from "@/lib/queries";
import { cn } from "@/lib/utils";

export default function AutomationsPage() {
  const { workspace, can } = useWorkspace();
  const rules = useRules(workspace.id);
  const queryClient = useQueryClient();
  const router = useRouter();
  const canEdit = can("campaigns:edit");

  async function toggle(r: RuleDTO) {
    queryClient.setQueryData<RuleDTO[]>(qk2.rules(workspace.id), (list) => list?.map((x) => (x.id === r.id ? { ...x, isActive: !x.isActive } : x)));
    try {
      await api(`/workspaces/${workspace.id}/rules/${r.id}/toggle`, { method: "POST" });
      toast.success(r.isActive ? "Rule paused" : "Rule activated", { description: r.name });
    } catch (err) {
      toastError(err);
    } finally {
      void queryClient.invalidateQueries({ queryKey: qk2.rules(workspace.id) });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automations"
        description="Rules that watch your campaigns around the clock and act when your thresholds are crossed."
        actions={canEdit && <Button asChild><Link href={`/w/${workspace.id}/automations/new`}><Plus /> New rule</Link></Button>}
      />

      <SuggestionsPanel />

      {can("data:view") && <BudgetOptimizerCard />}

      {rules.isError ? (
        <Card><ErrorState message={rules.error.message} onRetry={() => rules.refetch()} /></Card>
      ) : !rules.data ? (
        <Card className="gap-0 p-0"><LoadingState variant="table" rows={3} label="Loading rules" /></Card>
      ) : rules.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={Bot}
            title="No automation rules yet"
            description="Pause poor performers, scale winners and get alerts, automatically."
            action={canEdit && <Button asChild><Link href={`/w/${workspace.id}/automations/new`}><Plus /> Create a rule</Link></Button>}
          />
          <div className="stagger grid gap-3 border-t bg-sunken/60 p-5 md:grid-cols-3">
            {RULE_TEMPLATES.map((t) => (
              <Link
                key={t.name}
                href={`/w/${workspace.id}/automations/new?template=${encodeURIComponent(t.name)}`}
                className={cn("surface-card lift group p-4 outline-none hover:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring/50", !canEdit && "pointer-events-none opacity-60")}
              >
                <p className="text-sm font-bold">{t.name}</p>
                <p className="mt-1 text-[0.8125rem] text-muted-foreground">{t.description}</p>
                <p className="mt-2.5 text-[0.8125rem] font-semibold text-primary">Use this rule <span aria-hidden className="inline-block transition-transform duration-200 group-hover:translate-x-0.5">→</span></p>
              </Link>
            ))}
          </div>
        </Card>
      ) : (
        <div className="stagger space-y-3">
          {rules.data.map((r) => (
            <Card
              key={r.id}
              className="lift cursor-pointer gap-0 p-0 hover:border-primary/40"
              onClick={() => router.push(`/w/${workspace.id}/automations/${r.id}`)}
            >
              <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-200", r.isActive ? "bg-primary-soft text-primary-ink" : "bg-neutral-soft text-muted-foreground")}>
                  <Zap className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[0.9375rem] font-bold">{r.name}</h3>
                    <Badge variant="secondary" className="text-[10px]">{r.frequency === "HOURLY" ? "Hourly" : "Daily"}</Badge>
                    {r.requireApproval && <Badge variant="violet" className="text-[10px]">Asks first</Badge>}
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    If {describeConditions(r.conditions, r.conditionLogic, workspace.currency)} ({r.lookbackDays}d) → {r.actions.map((a) => describeAction(a, workspace.currency).toLowerCase()).join(", ")}
                  </p>
                  <p className={cn("mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground", r.lastRun?.status === "FAILED" && "text-destructive")}>
                    <Clock className="size-3" aria-hidden />
                    {r.lastRun
                      ? `Last run ${timeAgo(r.lastRun.startedAt)} · ${r.lastRun.matched} matched${r.lastRun.status === "FAILED" ? " · failed" : ""}`
                      : "Hasn't run yet"}
                  </p>
                </div>
                {canEdit && (
                  <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-2.5 self-start rounded-full border bg-sunken py-1 pr-1.5 pl-3 text-[0.8125rem] font-semibold sm:self-center">
                    <span className={r.isActive ? "text-success" : "text-muted-foreground"}>{r.isActive ? "Active" : "Paused"}</span>
                    <Switch checked={r.isActive} onCheckedChange={() => toggle(r)} />
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
