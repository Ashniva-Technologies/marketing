"use client";

import { PLATFORM_INFO, type RuleSuggestionDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2, useRuleSuggestions } from "@/lib/queries";
import { describeSuggestionAction } from "./rule-text";

/** Suggestions sharing a pair key (a budget cut and the increase it funds) are shown and decided as one. */
function groupPairs(list: RuleSuggestionDTO[]): RuleSuggestionDTO[][] {
  const out: RuleSuggestionDTO[][] = [];
  const byKey = new Map<string, RuleSuggestionDTO[]>();
  for (const s of list) {
    if (!s.pairKey) {
      out.push([s]);
      continue;
    }
    const group = byKey.get(s.pairKey);
    if (group) group.push(s);
    else {
      const g = [s];
      byKey.set(s.pairKey, g);
      out.push(g);
    }
  }
  // The cut first, then the increase it funds.
  return out.map((g) => [...g].sort((a, b) => Number(a.actions.some((x) => x.type === "INCREASE_BUDGET")) - Number(b.actions.some((x) => x.type === "INCREASE_BUDGET"))));
}

/** What rules in "ask me first" mode want to do, waiting for a yes or no. Renders nothing when there are none. */
export function SuggestionsPanel() {
  const { workspace, can } = useWorkspace();
  const suggestions = useRuleSuggestions(workspace.id);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = can("campaigns:edit");
  const list = suggestions.data ?? [];
  if (list.length === 0) return null;

  async function decide(group: RuleSuggestionDTO[], verb: "approve" | "dismiss") {
    const s = group[0]!;
    setBusy(s.id);
    try {
      await api(`/workspaces/${workspace.id}/rule-suggestions/${s.id}/${verb}`, { method: "POST" });
      toast.success(verb === "approve" ? "Applied" : "Dismissed", { description: group.map((g) => g.campaignName).join(" → ") });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk2.ruleSuggestions(workspace.id) }),
        queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
      ]);
    }
  }

  const groups = groupPairs(list);
  const line = (s: RuleSuggestionDTO) => s.actions.map((a) => describeSuggestionAction(a, s.currency ?? workspace.currency).toLowerCase()).join(", ");

  return (
    <Card className="gap-0 overflow-hidden border-warning/35 p-0 animate-rise" data-testid="rule-suggestions">
      <div className="flex items-start gap-3 border-b bg-warning-soft/60 px-5 py-4">
        <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-warning text-warning animate-ring-pulse" />
        <div className="min-w-0">
        <h2 className="type-section-title">Waiting for your approval</h2>
        <p className="text-sm text-muted-foreground">
          {groups.length} {groups.length === 1 ? "change" : "changes"} suggested by your rules, the budget optimizer and the AI copilot. Nothing happens on the platform until you approve.
        </p>
        </div>
      </div>
      <ul className="stagger divide-y">
        {groups.map((group) => {
          const s = group[0]!;
          const pair = group.length > 1;
          return (
            <li key={s.id} className="flex flex-col gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-[color-mix(in_oklch,var(--primary-soft)_35%,var(--card))] sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <PlatformIcon platform={s.platform} size="md" />
                <div className="min-w-0">
                  {pair ? (
                    <>
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                        {group.map((g, i) => (
                          <span key={g.id} className="inline-flex items-center gap-1.5">
                            {i > 0 && <ArrowRight className="size-3.5 text-muted-foreground" aria-label="funds" />}
                            <Link href={`/w/${workspace.id}/campaigns/${g.campaignId}`} className="truncate underline-offset-4 hover:underline">
                              {g.campaignName}
                            </Link>
                          </span>
                        ))}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Balanced move: {group.map((g) => `${g.campaignName}: ${line(g)}`).join(" · ")}. Approved together, so the total daily budget stays the same · from “{s.ruleName}” {timeAgo(s.createdAt)}
                      </p>
                    </>
                  ) : (
                    <>
                      <Link href={`/w/${workspace.id}/campaigns/${s.campaignId}`} className="block truncate text-sm font-semibold underline-offset-4 hover:underline">
                        {s.campaignName}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {PLATFORM_INFO[s.platform].name} · {line(s)} · from “{s.ruleName}” {timeAgo(s.createdAt)}
                      </p>
                    </>
                  )}
                </div>
              </div>
              {canEdit && (
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={() => decide(group, "approve")} loading={busy === s.id}>
                    {busy !== s.id && <Check />} {pair ? "Approve both" : "Approve"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => decide(group, "dismiss")} disabled={busy === s.id}>
                    <X /> Dismiss
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
