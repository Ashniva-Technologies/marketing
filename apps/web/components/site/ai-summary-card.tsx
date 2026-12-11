"use client";

import { SITE_SUMMARY_LANGUAGES, type SiteAiSummaryDTO, type SiteSummaryLanguage } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";

const base = (ws: string, id: string) => `/workspaces/${ws}/site/properties/${id}/ai-summary`;
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Last week in three or four plain lines, from AI when the organization has it, otherwise from simple rules. */
export function AiSummaryCard({ workspaceId, propertyId, canEdit }: { workspaceId: string; propertyId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const key = ["site-ai-summary", workspaceId, propertyId];
  const summary = useQuery({ queryKey: key, queryFn: () => api<SiteAiSummaryDTO>(base(workspaceId, propertyId)), staleTime: 5 * 60_000 });
  const put = (data: SiteAiSummaryDTO) => queryClient.setQueryData(key, data);
  const regenerate = useMutation({ mutationFn: () => api<SiteAiSummaryDTO>(`${base(workspaceId, propertyId)}/regenerate`, { method: "POST" }), onSuccess: put, onError: toastError });
  const language = useMutation({
    mutationFn: (value: SiteSummaryLanguage) => api<SiteAiSummaryDTO>(`${base(workspaceId, propertyId)}/settings`, { method: "PUT", body: { language: value } }),
    onSuccess: put,
    onError: toastError,
  });

  const data = summary.data;
  if (summary.isError || (!data && !summary.isLoading)) return null;
  const busy = regenerate.isPending || language.isPending;

  return (
    <SectionCard
      rise
      title={
        <span className="inline-flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden />
          {data?.source === "RULES" ? "Last week in short" : "AI summary"}
        </span>
      }
      description={data ? `${shortDay(data.weekStart)} – ${shortDay(data.weekEnd)}${data.source === "RULES" ? " · written from your numbers (AI not used)" : ""}` : "Reading last week…"}
      action={
        canEdit && data ? (
          <div className="flex items-center gap-2">
            <select
              aria-label="Summary language"
              value={data.language}
              disabled={busy}
              onChange={(e) => language.mutate(e.target.value as SiteSummaryLanguage)}
              className="h-9 rounded-lg border border-input bg-card px-2 text-sm"
            >
              {SITE_SUMMARY_LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !data.canRegenerate}
              onClick={() => regenerate.mutate()}
              title={data.regenerationsLeft > 0 ? `${data.regenerationsLeft} regenerations left this week` : "No regenerations left this week"}
            >
              <RefreshCw className={busy ? "size-4 animate-spin" : "size-4"} aria-hidden />
              Regenerate
            </Button>
          </div>
        ) : undefined
      }
    >
      {data ? (
        <ol className="space-y-2">
          {data.lines.map((line, i) => (
            <li key={i} className={i === data.lines.length - 1 ? "text-sm font-semibold" : "text-sm text-muted-foreground"}>
              {line}
            </li>
          ))}
        </ol>
      ) : (
        <div className="space-y-2" aria-hidden>
          {[0, 1, 2].map((i) => <div key={i} className="h-4 animate-pulse rounded bg-muted" style={{ width: `${90 - i * 15}%` }} />)}
        </div>
      )}
    </SectionCard>
  );
}
