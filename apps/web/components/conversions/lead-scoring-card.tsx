"use client";

import type { LeadScoringOverviewDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState, LoadingState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { money, timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";

const key = (workspaceId: string) => ["lead-scoring", workspaceId] as const;

/** Predicted lead value: what the model learned, and "Send predicted value to ad platforms". */
export function LeadScoringCard({ workspaceId, canConfigure, canRetrain }: { workspaceId: string; canConfigure: boolean; canRetrain: boolean }) {
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: key(workspaceId), queryFn: () => api<LeadScoringOverviewDTO>(`/workspaces/${workspaceId}/lead-scoring`) });
  const [busy, setBusy] = useState<string | null>(null);
  const data = overview.data;

  async function save(body: Settings, label: string) {
    setBusy(label);
    try {
      const next = await api<LeadScoringOverviewDTO>(`/workspaces/${workspaceId}/lead-scoring`, { method: "PATCH", body });
      queryClient.setQueryData(key(workspaceId), next);
      toast.success("Saved");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  async function retrain() {
    setBusy("retrain");
    try {
      const next = await api<LeadScoringOverviewDTO>(`/workspaces/${workspaceId}/lead-scoring/retrain`, { method: "POST" });
      queryClient.setQueryData(key(workspaceId), next);
      toast.success(next.kind === "model" ? "Model retrained" : "Scored with the rules", { description: next.kind === "model" ? `Learned from ${next.labeled} marked leads.` : `Mark at least ${next.minLabeled} leads Qualified, Won or Lost to train on your own results.` });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SectionCard
      rise
      title="Predicted lead value"
      description="Every new lead gets a 0-100 score and a likely value, learned each night from the leads your team marked Qualified, Won or Lost."
      action={canRetrain ? <Button size="sm" variant="outline" loading={busy === "retrain"} onClick={retrain}><RefreshCw /> Retrain now</Button> : undefined}
    >
      {overview.isError ? (
        <ErrorState message="Couldn't load lead scoring." onRetry={() => overview.refetch()} />
      ) : !data ? (
        <LoadingState variant="table" rows={2} label="Loading lead scoring" />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
            <Badge variant={data.kind === "model" ? "success" : "secondary"} dot>{data.kind === "model" ? "Trained on your leads" : "Rule-based"}</Badge>
            <span className="text-muted-foreground">
              {data.kind === "model"
                ? `${data.labeled} marked leads (${data.positives} good)${data.auc != null ? ` · ranks a good lead above a bad one ${Math.round(data.auc * 100)}% of the time` : ""}`
                : `${data.labeled} of ${data.minLabeled} marked leads needed to train on your own results`}
            </span>
            {data.trainedAt && <span className="text-muted-foreground">· trained {timeAgo(data.trainedAt)}</span>}
            <span className="text-muted-foreground">· {data.scoredLeads} leads scored</span>
            <span className="text-muted-foreground">· average won value {data.avgWonValue != null ? money(data.avgWonValue, data.currency) : "not known yet"}</span>
          </div>
          {data.topFeatures.length > 0 && (
            <div>
              <div className="mb-2 text-[0.8125rem] font-semibold text-muted-foreground">{data.kind === "model" ? "What the model learned" : "What the rules look at"}</div>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {data.topFeatures.map((f) => (
                  <li key={f.label} className="flex items-center gap-2 text-[0.8125rem]">
                    {f.impact >= 0 ? <ArrowUp className="size-3.5 shrink-0 text-success" aria-label="Raises the score" /> : <ArrowDown className="size-3.5 shrink-0 text-destructive" aria-label="Lowers the score" />}
                    <span className="min-w-0 flex-1 truncate" title={f.label}>{f.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="space-y-3 rounded-lg border p-3.5">
            <label className="flex items-start justify-between gap-3">
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="size-3.5" aria-hidden /> Send predicted value to ad platforms</span>
                <span className="block text-xs text-muted-foreground">
                  An early conversion with the lead&apos;s predicted value goes through Conversions, so value-based bidding can learn before the real outcome. Shown as &ldquo;Predicted value&rdquo; in the events log.
                </span>
              </span>
              <Switch checked={data.sendPredicted} disabled={!canConfigure || busy === "send"} onCheckedChange={(v) => save({ sendPredicted: v }, "send")} aria-label="Send predicted value to ad platforms" />
            </label>
            {data.sendPredicted && <PredictedSettings key={`${data.predictedEventName}|${data.minScore}`} data={data} canConfigure={canConfigure} save={save} />}
            {data.sendPredicted && data.avgWonValue == null && (
              <p className="rounded-md bg-warning-soft px-2.5 py-2 text-xs text-warning">Nothing is sent until some Won leads have a value: the predicted value is the score times the average won value.</p>
            )}
          </div>
        </div>
      )}
    </SectionCard>
  );
}

type Settings = Partial<Pick<LeadScoringOverviewDTO, "sendPredicted" | "predictedEventName" | "googleStage" | "minScore">>;

/** Event name, Google stage and minimum score; drafts restart whenever the saved values change. */
function PredictedSettings({ data, canConfigure, save }: { data: LeadScoringOverviewDTO; canConfigure: boolean; save: (body: Settings, label: string) => Promise<void> }) {
  const [eventName, setEventName] = useState(data.predictedEventName);
  const [minScore, setMinScore] = useState(String(data.minScore));
  const min = Number(minScore);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="space-y-1">
        <span className="block text-[13px] font-semibold">Meta event name</span>
        <Input value={eventName} disabled={!canConfigure} maxLength={50} onChange={(e) => setEventName(e.target.value)} onBlur={() => eventName.trim() && eventName !== data.predictedEventName && save({ predictedEventName: eventName.trim() }, "event")} />
        <span className="block text-xs text-muted-foreground">Its own event, so it never counts as a real Qualified or Converted.</span>
      </label>
      <label className="space-y-1">
        <span className="block text-[13px] font-semibold">Google: goes as</span>
        <select
          className="h-9 w-full rounded-md border bg-background px-2.5 text-sm"
          value={data.googleStage}
          disabled={!canConfigure}
          onChange={(e) => save({ googleStage: e.target.value as "QUALIFIED" | "WON" }, "google")}
        >
          <option value="WON">The Won conversion</option>
          <option value="QUALIFIED">The Qualified conversion</option>
        </select>
        <span className="block text-xs text-muted-foreground">Same order id: the real value later restates it, never counted twice.</span>
      </label>
      <label className="space-y-1">
        <span className="block text-[13px] font-semibold">Only scores of at least</span>
        <Input type="number" min={0} max={100} value={minScore} disabled={!canConfigure} onChange={(e) => setMinScore(e.target.value)} onBlur={() => Number.isInteger(min) && min >= 0 && min <= 100 && min !== data.minScore && save({ minScore: min }, "min")} />
        <span className="block text-xs text-muted-foreground">0 sends every scored lead with a value.</span>
      </label>
    </div>
  );
}
