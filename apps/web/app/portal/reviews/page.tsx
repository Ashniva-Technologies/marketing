"use client";

import type { PortalDeckDTO, PortalFeedbackDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileX, Presentation } from "lucide-react";
import { EmptyState } from "@/components/app/states";
import { FeedbackSurvey } from "@/components/feedback/feedback-survey";
import { PortalFrame } from "@/components/portal/portal-nav";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { longDate } from "@/lib/format";
import { portalApi } from "@/lib/portal-api";

/** Review decks the agency shared, and the feedback survey when one is open for this person. */
export default function PortalReviewsPage() {
  return <PortalFrame>{(ws) => <Reviews key={ws.id} workspaceId={ws.id} name={ws.name} />}</PortalFrame>;
}

function Reviews({ workspaceId, name }: { workspaceId: string; name: string }) {
  const queryClient = useQueryClient();
  const feedbackKey = ["portal", workspaceId, "feedback"];
  const feedback = useQuery({ queryKey: feedbackKey, queryFn: () => portalApi<PortalFeedbackDTO>(`/w/${workspaceId}/feedback`) });
  const decks = useQuery({ queryKey: ["portal", workspaceId, "decks"], queryFn: () => portalApi<PortalDeckDTO[]>(`/w/${workspaceId}/decks`) });
  const open = feedback.data?.open;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-[0.8125rem] font-semibold text-muted-foreground">{name}</p>
        <h1 className="type-page-title">Reviews</h1>
        <p className="text-sm text-muted-foreground">Review decks from your meetings with your agency, and a quick question about how they&apos;re doing.</p>
      </div>

      {open && (
        <section aria-label="Feedback" className="surface-card p-5 sm:p-6">
          <FeedbackSurvey
            data={open}
            onAnswer={async (body) => queryClient.setQueryData(feedbackKey, await portalApi<PortalFeedbackDTO>(`/w/${workspaceId}/feedback`, { method: "POST", body }))}
          />
        </section>
      )}

      {decks.isError ? (
        <EmptyState icon={FileX} title="Couldn't load review decks" description="Try again in a moment." />
      ) : !decks.data ? (
        <div className="space-y-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : decks.data.length === 0 ? (
        <EmptyState icon={Presentation} title="No review decks yet" description="When your agency shares a monthly or quarterly review, you can download it here." />
      ) : (
        <ul className="space-y-2">
          {decks.data.map((d) => (
            <li key={d.id} className="surface-card flex flex-wrap items-center gap-3 p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink">
                <Presentation className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{d.title}</p>
                <p className="text-xs text-muted-foreground">
                  {longDate(d.periodStart)} – {longDate(d.periodEnd)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" asChild>
                  <a href={`/api/portal/w/${workspaceId}/decks/${d.id}/download?format=pdf`} download>
                    <Download /> PDF
                  </a>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <a href={`/api/portal/w/${workspaceId}/decks/${d.id}/download?format=pptx`} download>
                    <Download /> PowerPoint
                  </a>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
