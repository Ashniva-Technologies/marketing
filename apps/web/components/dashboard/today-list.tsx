"use client";

import { PLATFORM_INFO, type TodayItemDTO, type TodayKind } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ClipboardCheck, Coins, Loader2, PauseCircle, Plug, TrendingDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";
import { qk2, useToday } from "@/lib/queries";
import { cn } from "@/lib/utils";

const ICONS: Record<TodayKind, typeof Coins> = {
  delivery: AlertTriangle,
  no_conversions: Coins,
  losing_money: TrendingDown,
  connection: Plug,
  suggestions: ClipboardCheck,
};

const TONE: Record<TodayKind, "bad" | "warn" | "info"> = {
  delivery: "bad",
  no_conversions: "bad",
  losing_money: "bad",
  connection: "warn",
  suggestions: "info",
};

/** The few things most worth doing today, each with where to do it and, for money-wasters, a one-click pause. */
export function TodayList() {
  const { workspace, can } = useWorkspace();
  const today = useToday(workspace.id);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = can("campaigns:edit");
  if (!today.data) return null;
  const { items, running } = today.data;
  if (items.length === 0 && running === 0) return null;

  async function pause(item: TodayItemDTO) {
    if (!item.campaignId) return;
    setBusy(item.id);
    try {
      await api(`/workspaces/${workspace.id}/campaigns/${item.campaignId}/status`, { method: "PATCH", body: { status: "PAUSED" } });
      toast.success("Campaign paused", { description: item.title });
      await Promise.all([queryClient.invalidateQueries({ queryKey: qk2.today(workspace.id) }), queryClient.invalidateQueries({ queryKey: ["campaigns"] })]);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SectionCard
      rise
      data-testid="today-list"
      title="What to do today"
      description={items.length === 0 ? "Nothing needs your attention right now." : `${items.length} ${items.length === 1 ? "thing" : "things"} worth a look, most urgent first.`}
    >
      {items.length === 0 ? (
        <div className="flex items-center gap-3 rounded-[14px] bg-success-soft/70 p-3.5 text-sm text-muted-foreground">
          <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden /> {running} {running === 1 ? "campaign is" : "campaigns are"} running and none is losing money, stuck or rejected.
        </div>
      ) : (
        <ul className="stagger space-y-2.5">
          {items.map((item) => {
            const Icon = ICONS[item.kind];
            const tone = TONE[item.kind];
            return (
              <li
                key={item.id}
                className={cn(
                  "flex flex-wrap items-start gap-x-3.5 gap-y-3 rounded-[14px] border p-3.5",
                  tone === "bad" && "border-destructive/20 bg-[color-mix(in_oklch,var(--destructive-soft)_55%,var(--card))]",
                  tone === "warn" && "border-warning/25 bg-[color-mix(in_oklch,var(--warning-soft)_55%,var(--card))]",
                  tone === "info" && "border-primary/15 bg-[color-mix(in_oklch,var(--primary-soft)_55%,var(--card))]",
                )}
              >
                <span className="flex size-[30px] shrink-0 items-center justify-center rounded-[9px] bg-card text-primary-ink shadow-soft-1">
                  {item.platform ? <PlatformIcon platform={item.platform} size="sm" /> : <Icon className="size-4" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold">{item.title}</div>
                  <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
                    {item.platform && item.kind !== "connection" && <>{PLATFORM_INFO[item.platform].name} · </>}
                    {item.detail}
                  </p>
                </div>
                <div className="flex w-full flex-none items-center gap-2 sm:pl-11">
                  {item.canPause && canEdit && (
                    <Button size="sm" variant="outline" onClick={() => pause(item)} disabled={busy === item.id}>
                      {busy === item.id ? <Loader2 className="animate-spin" /> : <PauseCircle />} Pause
                    </Button>
                  )}
                  <Button asChild size="sm" variant="ghost"><Link href={item.href}>Open</Link></Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
