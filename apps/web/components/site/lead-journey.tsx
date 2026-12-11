"use client";

import { CHANNEL_LABELS } from "@ashniva/shared";
import { format, parseISO } from "date-fns";
import { Globe, MousePointerClick, Navigation, Video } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context";
import { Player } from "@/components/site/forms-replay-views";
import { LeadTouches } from "@/components/site/multitouch-views";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useLeadJourney } from "@/lib/site-queries";
import { cn } from "@/lib/utils";

const INTENT_TONE = { hot: "bg-destructive-soft text-destructive", warm: "bg-warning-soft text-warning", cold: "bg-neutral-soft text-muted-foreground" } as const;
const INTENT_LABEL = { hot: "Hot lead", warm: "Warm lead", cold: "Cold lead" } as const;

/** What this lead did on the client's website before and after filling the form. Shown inside the lead's side panel. */
export function LeadJourney({ leadId }: { leadId: string }) {
  const { workspace, can } = useWorkspace();
  const [watching, setWatching] = useState<{ propertyId: string; sessionId: string } | null>(null);
  const journey = useLeadJourney(workspace.id, can("data:view") ? leadId : null);
  if (!can("data:view") || journey.isError) return null;
  if (journey.isPending) return <Skeleton className="h-16 rounded-xl" />;
  const j = journey.data;
  if (!j.found) {
    return (
      <div className="space-y-1.5">
        <div className="text-[0.8125rem] font-semibold text-muted-foreground">Website journey</div>
        <p className="surface-sunken px-3.5 py-3 text-[0.8125rem] text-muted-foreground">No website visits matched this lead. Visits show up here when the lead typed the same email or phone into a form on a tracked site.</p>
      </div>
    );
  }
  // Leaving a page adds a "leave" row; fold its time and scroll into the page view above it.
  const steps: { key: string; at: string; kind: "page" | "event"; label: string; detail: string }[] = [];
  for (const e of j.events) {
    if (e.type === "leave") {
      const last = [...steps].reverse().find((s) => s.kind === "page" && s.label === (e.path ?? ""));
      if (last) last.detail = [last.detail, e.engagedSec ? `${e.engagedSec}s on page` : "", e.scrollPct ? `scrolled ${e.scrollPct}%` : ""].filter(Boolean).join(" · ");
      continue;
    }
    steps.push({
      key: `${e.at}-${steps.length}`,
      at: e.at,
      kind: e.type === "pageview" ? "page" : "event",
      label: e.type === "pageview" ? (e.path ?? "/") : (e.name ?? "event"),
      detail: e.type === "pageview" && e.channel ? [CHANNEL_LABELS[e.channel], e.campaign ?? e.source].filter(Boolean).join(" · ") : "",
    });
  }
  return (
    <div className="space-y-2.5">
      <div className="text-[0.8125rem] font-semibold text-muted-foreground">Website journey</div>
      {j.intent && (
        <div className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", INTENT_TONE[j.intent.level])}>{INTENT_LABEL[j.intent.level]} · {j.intent.score}</span>
          <span className="text-muted-foreground">{j.intent.reasons.length ? j.intent.reasons.join(" · ") : "Only a short look at the site so far"}</span>
        </div>
      )}
      <p className="text-[0.8125rem] text-muted-foreground">
        {j.sessions} {j.sessions === 1 ? "visit" : "visits"}
        {j.firstChannel && <> · first came from <span className="font-semibold text-foreground">{CHANNEL_LABELS[j.firstChannel]}</span>{j.firstCampaign && <> ({j.firstCampaign})</>}</>}
      </p>
      <LeadTouches leadId={leadId} />
      {j.recordings.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-muted-foreground">Watch how they used the site</div>
          <div className="flex flex-wrap gap-2">
            {j.recordings.slice(0, 6).map((r) => (
              <Button key={r.sessionId} variant="outline" size="sm" onClick={() => setWatching(r)}>
                <Video />{format(parseISO(r.startedAt), "d MMM, h:mm a")} · {r.durationSec >= 60 ? `${Math.floor(r.durationSec / 60)}m ${r.durationSec % 60}s` : `${r.durationSec}s`}
              </Button>
            ))}
          </div>
        </div>
      )}
      <Dialog open={!!watching} onOpenChange={(open) => { if (!open) setWatching(null); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Website visit</DialogTitle>
            <DialogDescription>Typed text is hidden. Idle time is skipped.</DialogDescription>
          </DialogHeader>
          {watching && <Player key={watching.sessionId} workspaceId={workspace.id} propertyId={watching.propertyId} sessionId={watching.sessionId} />}
        </DialogContent>
      </Dialog>
      <ol className="surface-sunken max-h-72 space-y-0 divide-y overflow-y-auto">
        {steps.map((s) => (
          <li key={s.key} className="flex items-start gap-2.5 px-3.5 py-2.5">
            <span className="mt-0.5 text-muted-foreground">{s.kind === "page" ? <Navigation className="size-3.5" aria-hidden /> : <MousePointerClick className="size-3.5 text-primary" aria-hidden />}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[0.8125rem] font-medium [overflow-wrap:anywhere]">{s.label}</div>
              {s.detail && <div className="text-xs text-muted-foreground">{s.detail}</div>}
            </div>
            <time className="shrink-0 text-xs text-muted-foreground tabular" dateTime={s.at}>{format(parseISO(s.at), "d MMM, h:mm a")}</time>
          </li>
        ))}
      </ol>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Globe className="size-3" aria-hidden />Matched by the email or phone typed into a form.</p>
    </div>
  );
}
