"use client";

/**
 * The builder's "Client approval" card on the Review step: send the draft to the client, see
 * their answer, send a new version after edits, or (owners and admins) publish without the
 * client's approval with a reason, which is audit-logged.
 */
import type { DraftApprovalStateDTO, DraftDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, ExternalLink, Rocket, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ApprovalStatusBadge } from "@/components/approvals/approval-view";
import { useWorkspace } from "@/components/app/workspace-context";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { toastError } from "@/lib/forms";

export function ClientApprovalCard({
  draftId: initialId,
  name,
  saveNow,
  onLaunched,
}: {
  draftId: string | null;
  name: string;
  saveNow: () => Promise<string>;
  onLaunched: (res: DraftDTO) => void;
}) {
  const { workspace, can } = useWorkspace();
  const qc = useQueryClient();
  const [draftId, setDraftId] = useState(initialId);
  const [dialog, setDialog] = useState<"send" | "override" | null>(null);
  const [title, setTitle] = useState(name);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const key = ["draft-approval", workspace.id, draftId];
  const state = useQuery({
    queryKey: key,
    queryFn: () => api<DraftApprovalStateDTO>(`/workspaces/${workspace.id}/drafts/${draftId}/approval`),
    enabled: !!draftId,
    refetchOnWindowFocus: true,
  });
  const s = state.data;
  const a = s?.approval;
  const open = a && a.status !== "CANCELLED";
  if (draftId && !s) return null;
  if (!open && (!can("approvals:send") || (s && !s.portalReady))) return null;

  async function send() {
    setBusy(true);
    try {
      const id = await saveNow();
      setDraftId(id);
      if (a && a.status !== "CANCELLED") {
        await api(`/workspaces/${workspace.id}/approvals/${a.id}/versions`, { method: "POST", body: { note: note.trim() || undefined } });
      } else {
        await api(`/workspaces/${workspace.id}/approvals`, { method: "POST", body: { kind: "DRAFT", title: title.trim() || name, draftId: id, note: note.trim() || undefined } });
      }
      toast.success("Sent to your client for approval.");
      setDialog(null);
      void qc.invalidateQueries({ queryKey: ["draft-approval", workspace.id] });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function override() {
    setBusy(true);
    try {
      const id = await saveNow();
      const res = await api<DraftDTO>(`/workspaces/${workspace.id}/drafts/${id}/launch`, { method: "POST", body: { override: true, reason: reason.trim() } });
      setDialog(null);
      onLaunched(res);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="animate-rise" style={{ "--i": 2 } as React.CSSProperties}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClipboardCheck className="size-4" /> Client approval
        </CardTitle>
        <CardDescription>
          {!open
            ? "Let your client approve the ads in their portal before they go live."
            : s?.stale
              ? "You changed the draft after the client approved it. Send them the new version."
              : a.status === "APPROVED"
                ? "Your client approved this version. You can publish."
                : a.status === "CHANGES_REQUESTED"
                  ? "Your client asked for changes. Make them and send a new version."
                  : "Waiting for your client. Publishing unlocks when they approve."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {open && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ApprovalStatusBadge status={a.status} />
            <Button asChild size="sm" variant="ghost">
              <Link href={`/w/${workspace.id}/approvals?approval=${a.id}`}>
                <ExternalLink /> v{a.version} · {a.comments} {a.comments === 1 ? "comment" : "comments"}
              </Link>
            </Button>
          </div>
        )}
        {can("approvals:send") && (!open || s?.stale || a.status === "CHANGES_REQUESTED") && (
          <Button className="w-full" variant="outline" onClick={() => setDialog("send")}>
            <Send /> {open ? "Send new version" : "Send to client for approval"}
          </Button>
        )}
        {open && s?.blocked && can("approvals:override") && (
          <Button className="w-full" variant="ghost" onClick={() => setDialog("override")}>
            <Rocket /> Publish without approval…
          </Button>
        )}
      </CardContent>

      <Dialog open={dialog === "send"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{open ? "Send the new version" : "Send to client for approval"}</DialogTitle>
            <DialogDescription>The draft is saved and your client sees each ad as it will look. They get an email with a link to their portal.</DialogDescription>
          </DialogHeader>
          {!open && (
            <FormField id="ca-title" label="Title">
              <Input id="ca-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </FormField>
          )}
          <FormField id="ca-note" label="Note for the client (optional)">
            <Textarea id="ca-note" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button onClick={send} loading={busy}>
              <Send /> Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "override"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish without the client&apos;s approval?</DialogTitle>
            <DialogDescription>This is recorded in the activity log with your name and reason. The client still sees the approval in their portal.</DialogDescription>
          </DialogHeader>
          <FormField id="ca-reason" label="Reason">
            <Textarea id="ca-reason" rows={2} value={reason} maxLength={500} placeholder="e.g. Client approved on a call" onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={override} loading={busy} disabled={reason.trim().length < 3}>
              <Rocket /> Publish anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
