"use client";

import type { ApprovalDetailDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, FileX, MapPin, MessageSquareWarning, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ApprovalSnapshotView, ApprovalStatusBadge, ApprovalThread, ChangesList, kindLabel, type Pin } from "@/components/approvals/approval-view";
import { EmptyState } from "@/components/app/states";
import { PortalFrame, findInWorkspaces } from "@/components/portal/portal-nav";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { longDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { portalApi } from "@/lib/portal-api";
import { cn } from "@/lib/utils";

type Detail = ApprovalDetailDTO & { canDecide: boolean };

export default function PortalApprovalPage() {
  const { approvalId } = useParams<{ approvalId: string }>();
  return <PortalFrame>{(ws, me) => <ApprovalReview id={approvalId} workspaceIds={[ws.id, ...me.workspaces.map((w) => w.id).filter((x) => x !== ws.id)]} />}</PortalFrame>;
}

function ApprovalReview({ id, workspaceIds }: { id: string; workspaceIds: string[] }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["portal-approval", id],
    queryFn: () => findInWorkspaces(workspaceIds, (ws) => portalApi<Detail>(`/w/${ws}/approvals/${id}`)),
    retry: false,
  });
  const [shown, setShown] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [pinMode, setPinMode] = useState(false);
  const [pin, setPin] = useState<Pin | null>(null);
  const [busy, setBusy] = useState(false);

  if (q.isError) {
    return (
      <EmptyState
        icon={FileX}
        title="This approval isn't available"
        description="It may have been withdrawn, or it belongs to another account."
        action={
          <Button asChild variant="outline">
            <Link href="/approvals">All approvals</Link>
          </Button>
        }
      />
    );
  }
  if (!q.data) return <Skeleton className="h-96 rounded-xl" />;
  const { workspaceId, item: a } = q.data;
  const latest = a.versions[a.versions.length - 1]!;
  const version = a.versions.find((v) => v.version === (shown ?? a.version)) ?? latest;
  const isLatest = version.version === a.version;
  const hasImages = !!version.snapshot.media?.some((m) => m.type === "IMAGE");
  const base = `/w/${workspaceId}/approvals/${a.id}`;
  const update = (next: Detail) => qc.setQueryData(["portal-approval", id], { workspaceId, item: next });
  const reload = () => void qc.invalidateQueries({ queryKey: ["portal-approval", id] });

  async function send(kind: "comment" | "APPROVED" | "CHANGES_REQUESTED") {
    setBusy(true);
    try {
      const body = comment.trim();
      if (kind === "comment") {
        await portalApi(`${base}/comments`, { method: "POST", body: { body, ...(pin ? { pin } : {}) } });
        reload();
      } else {
        const res = await portalApi<Detail>(`${base}/decision`, { method: "POST", body: { decision: kind, version: a.version, comment: body || undefined, ...(pin ? { pin } : {}) } });
        update({ ...res, canDecide: a.canDecide });
        toast.success(kind === "APPROVED" ? "Approved. Your agency has been told." : "Sent. Your agency will make the changes and send a new version.");
        void qc.invalidateQueries({ queryKey: ["portal", workspaceId] });
      }
      setComment("");
      setPin(null);
      setPinMode(false);
    } catch (err) {
      toastError(err);
      if ((err as { status?: number }).status === 409) reload();
    } finally {
      setBusy(false);
    }
  }

  const canAnswer = a.canDecide && isLatest && (a.status === "PENDING" || a.status === "CHANGES_REQUESTED");
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-5">
        <Link href="/approvals" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> All approvals
        </Link>
        <div className="space-y-2">
          <h1 className="type-page-title">{a.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <ApprovalStatusBadge status={a.status} client />
            <span>{kindLabel(a.kind)}</span>
            {a.sentBy && <span>· from {a.sentBy}</span>}
            {a.dueAt && a.status === "PENDING" && <span className={cn(a.overdue && "font-semibold text-destructive")}>· answer by {longDate(a.dueAt)}</span>}
          </div>
        </div>
        {a.versions.length > 1 && (
          <div role="group" aria-label="Version" className="flex flex-wrap gap-1">
            {a.versions.map((v) => (
              <button key={v.version} type="button" aria-pressed={v.version === version.version} onClick={() => setShown(v.version)} className={cn("h-8 rounded-md border px-3 text-xs font-semibold", v.version === version.version ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>
                Version {v.version}
                {v.version === a.version ? " (latest)" : ""}
              </button>
            ))}
          </div>
        )}
        {!isLatest && <p className="rounded-lg bg-warning-soft p-3 text-sm">You&apos;re looking at an older version. Answer on the latest one.</p>}
        <ChangesList changes={version.changes} />
        <ApprovalSnapshotView
          snapshot={{ ...version.snapshot, note: version.note }}
          comments={a.thread.filter((c) => c.version === version.version)}
          pageUrl={version.snapshot.page ? `/api/portal${base}/versions/${version.version}/page` : null}
          pinMode={pinMode && isLatest}
          draftPin={pin}
          onPin={(p) => {
            setPin(p);
            setPinMode(false);
          }}
        />
      </div>
      <aside className="space-y-4 lg:sticky lg:top-28 lg:self-start">
        <div className="surface-card space-y-3 p-4">
          <h2 className="text-base font-bold">{canAnswer ? "Your answer" : "Comment"}</h2>
          {a.status === "APPROVED" && isLatest && <p className="text-sm text-success">You approved version {a.version}.</p>}
          <Textarea aria-label="Your comment" rows={3} value={comment} maxLength={4000} onChange={(e) => setComment(e.target.value)} placeholder={canAnswer ? "What should change? (needed for “Request changes”)" : "Write a comment…"} />
          {hasImages && isLatest && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button size="sm" variant={pinMode ? "default" : "outline"} onClick={() => setPinMode((v) => !v)}>
                <MapPin /> {pin ? "Move pin" : pinMode ? "Click the image…" : "Pin on image"}
              </Button>
              {pin && (
                <Button size="sm" variant="ghost" onClick={() => setPin(null)}>
                  <X /> Remove pin
                </Button>
              )}
            </div>
          )}
          {canAnswer ? (
            <div className="grid gap-2">
              <Button onClick={() => void send("APPROVED")} loading={busy}>
                <Check /> Approve version {a.version}
              </Button>
              <Button variant="outline" onClick={() => void send("CHANGES_REQUESTED")} disabled={busy || !comment.trim()}>
                <MessageSquareWarning /> Request changes
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void send("comment")} disabled={busy || !comment.trim()}>
                Just comment
              </Button>
            </div>
          ) : (
            <Button onClick={() => void send("comment")} disabled={busy || !comment.trim()}>
              Comment
            </Button>
          )}
          {!a.canDecide && <p className="text-xs text-muted-foreground">You&apos;re previewing the portal. Only the client can approve.</p>}
        </div>
        <div className="surface-card space-y-3 p-4">
          <h2 className="text-base font-bold">Conversation</h2>
          <ApprovalThread
            comments={a.thread}
            busy={busy}
            onReply={async (parentId, body) => {
              try {
                await portalApi(`${base}/comments`, { method: "POST", body: { body, parentId } });
                reload();
              } catch (err) {
                toastError(err);
              }
            }}
          />
        </div>
      </aside>
    </div>
  );
}
