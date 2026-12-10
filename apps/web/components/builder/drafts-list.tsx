"use client";

import { PLATFORM_INFO, isPlatform, isPlatformShown, type DraftDTO } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import { FileClock, Trash2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2, useDrafts } from "@/lib/queries";

const STATUS: Record<DraftDTO["status"], { label: string; variant: "secondary" | "destructive" | "info" | "success" | "warning" }> = {
  DRAFT: { label: "Draft", variant: "secondary" },
  LAUNCHING: { label: "Launching", variant: "info" },
  LAUNCHED: { label: "Launched", variant: "success" },
  PARTIAL: { label: "Partly launched", variant: "warning" },
  FAILED: { label: "Launch failed", variant: "destructive" },
};

/** Unfinished campaigns from the builder, shown above the campaigns table. */
export function DraftsList({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const drafts = useDrafts(workspaceId);
  const queryClient = useQueryClient();
  const open = (drafts.data ?? []).filter((d) => d.status !== "LAUNCHED" && (!isPlatform(d.payload.platform) || isPlatformShown(d.payload.platform)));
  if (open.length === 0) return null;

  async function remove(d: DraftDTO) {
    try {
      await api(`/workspaces/${workspaceId}/drafts/${d.id}`, { method: "DELETE" });
      toast.success("Draft deleted");
      await queryClient.invalidateQueries({ queryKey: qk2.drafts(workspaceId) });
    } catch (err) {
      toastError(err);
    }
  }

  return (
    <Card className="gap-0 py-0 animate-rise">
      <div className="flex items-center gap-2.5 border-b px-4 py-3.5 sm:px-5">
        <span className="flex size-7 items-center justify-center rounded-lg bg-lilac-soft text-lilac-ink"><FileClock className="size-3.5" /></span>
        <span className="text-[15px] font-bold">Drafts</span>
        <Badge variant="secondary" className="h-5 px-1.5 text-[10px] tabular">{open.length}</Badge>
      </div>
      <ul className="stagger divide-y">
        {open.slice(0, 5).map((d) => (
          <li key={d.id} className="flex items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-sunken/60 sm:px-5">
            {isPlatform(d.payload.platform) && <PlatformIcon platform={d.payload.platform} size="sm" />}
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold">{d.name}</span>
                <Badge variant={STATUS[d.status].variant} dot className="h-5 shrink-0 text-[10px]">{STATUS[d.status].label}</Badge>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {d.status === "FAILED" && d.results?.[0]?.error && <span className="text-destructive">{d.results[0].error.slice(0, 80)} · </span>}
                {isPlatform(d.payload.platform) && `${PLATFORM_INFO[d.payload.platform].name} · `}
                Edited {timeAgo(d.updatedAt)}
                {d.createdBy && <> · {d.createdBy}</>}
              </div>
            </div>
            {canEdit && (
              <>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/w/${workspaceId}/campaigns/new?draft=${d.id}`}>Continue</Link>
                </Button>
                <Button size="icon-sm" variant="ghost" className="text-muted-foreground" onClick={() => remove(d)} aria-label="Delete draft">
                  <Trash2 />
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
