"use client";

import type { SiteSharedLeadDTO } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, ThumbsDown, ThumbsUp, Users } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { portalApi } from "@/lib/portal-api";

/** Recent leads with name and contact hidden; the client marks each good or not and can leave a note. */
export function PortalLeads({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const key = ["portal", workspaceId, "leads"];
  const leads = useQuery({ queryKey: key, queryFn: () => portalApi<SiteSharedLeadDTO[]>(`/w/${workspaceId}/leads`) });
  const send = useMutation({
    mutationFn: (v: { id: string; rating?: "good" | "bad" | null; comment?: string | null }) =>
      portalApi(`/w/${workspaceId}/leads/${v.id}/feedback`, { method: "POST", body: { rating: v.rating, comment: v.comment } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  if (leads.isError) return <EmptyState icon={Users} title="Couldn't load leads" description="Try again in a moment." />;
  return (
    <SectionCard rise title="Your leads" description="Tell us which leads were good and which were not. Names and contact details are hidden here.">
      {leads.data?.length === 0 && <EmptyState icon={Users} title="No leads in the last 30 days" description="New leads will show up here." />}
      <ul className="divide-y">
        {leads.data?.map((l) => (
          <li key={l.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-48">
                <div className="text-sm font-semibold">
                  {l.who} <span className="font-normal text-muted-foreground">{l.contact}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {new Date(l.createdAt).toLocaleDateString("en-IN")} · {l.source}
                  {l.campaign ? ` · ${l.campaign}` : ""}
                </div>
              </div>
              <Button size="sm" variant={l.rating === "good" ? "default" : "outline"} disabled={send.isPending || l.locked} aria-pressed={l.rating === "good"} onClick={() => send.mutate({ id: l.id, rating: "good" })}>
                <ThumbsUp />
                Good
              </Button>
              <Button size="sm" variant={l.rating === "bad" ? "destructive" : "outline"} disabled={send.isPending || l.locked} aria-pressed={l.rating === "bad"} onClick={() => send.mutate({ id: l.id, rating: "bad" })}>
                <ThumbsDown />
                Not good
              </Button>
              <Button size="sm" variant="ghost" onClick={() => { setOpen(open === l.id ? null : l.id); setText(l.comment ?? ""); }}>
                <MessageSquare />
                {l.comment ? "Edit note" : "Add note"}
              </Button>
            </div>
            {l.comment && open !== l.id && <p className="rounded-lg bg-muted px-3 py-2 text-sm">{l.comment}</p>}
            {open === l.id && (
              <div className="flex gap-2">
                <Input aria-label="Comment" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Called, wants a quote" />
                <Button size="sm" disabled={send.isPending} onClick={() => send.mutate({ id: l.id, comment: text }, { onSuccess: () => setOpen(null) })}>
                  Save
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
