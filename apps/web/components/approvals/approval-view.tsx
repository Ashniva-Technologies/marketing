"use client";

/**
 * What a client approves, shown the same way in the agency's app and in the client portal:
 * images and videos (with numbered comment pins), ad copy, a campaign draft as its ads will
 * look, a landing page in a frame, or a budget change. Plus the version's changes and the
 * comment thread. No data fetching here: pages pass data and callbacks in.
 */
import {
  APPROVAL_KINDS,
  APPROVAL_STATUS_LABEL,
  builderSpec,
  isBuilderDraft,
  money,
  monthLabel,
  type ApprovalChange,
  type ApprovalCommentDTO,
  type ApprovalSnapshot,
  type ApprovalStatus,
  type CreativeDTO,
} from "@ashniva/shared";
import { CheckCircle2, CornerDownRight, MapPin, MessageSquareWarning } from "lucide-react";
import { useState } from "react";
import { previewDataFor } from "@/components/builder/draft-utils";
import { PreviewPanel } from "@/components/previews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const kindLabel = (k: string) => APPROVAL_KINDS.find((x) => x.key === k)?.label ?? k;

const STATUS_VARIANT: Record<ApprovalStatus, "warning" | "destructive" | "success" | "secondary"> = {
  PENDING: "warning",
  CHANGES_REQUESTED: "destructive",
  APPROVED: "success",
  CANCELLED: "secondary",
};

export function ApprovalStatusBadge({ status, client = false }: { status: ApprovalStatus; client?: boolean }) {
  const label = client && status === "PENDING" ? "Needs your approval" : APPROVAL_STATUS_LABEL[status];
  return (
    <Badge variant={STATUS_VARIANT[status]} dot>
      {label}
    </Badge>
  );
}

export interface Pin {
  mediaId: string;
  x: number;
  y: number;
}

/** Comments with a pin, numbered in order (the numbers on the images). */
export function pinNumbers(comments: ApprovalCommentDTO[]) {
  const out = new Map<string, number>();
  let n = 0;
  for (const c of comments) if (c.pin) out.set(c.id, ++n);
  return out;
}

export function ApprovalSnapshotView({
  snapshot,
  comments = [],
  pageUrl,
  pinMode = false,
  draftPin,
  onPin,
}: {
  snapshot: ApprovalSnapshot;
  /** Comments of this version (their pins are drawn on the images) */
  comments?: ApprovalCommentDTO[];
  /** Address of the landing page preview frame */
  pageUrl?: string | null;
  /** Clicking an image drops a pin */
  pinMode?: boolean;
  draftPin?: Pin | null;
  onPin?: (pin: Pin) => void;
}) {
  const numbers = pinNumbers(comments);
  const media = snapshot.media ?? [];
  return (
    <div className="space-y-5">
      {snapshot.note && <p className="surface-sunken rounded-xl p-3.5 text-sm whitespace-pre-wrap">{snapshot.note}</p>}

      {snapshot.kind === "DRAFT" && snapshot.draft && <DraftPreview draft={snapshot.draft} media={media} />}

      {snapshot.copy && snapshot.copy.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {snapshot.copy.map((c, i) => (
            <div key={i} className="surface-card space-y-1.5 p-4">
              <div className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Option {i + 1}</div>
              {c.headline && <div className="text-[15px] font-bold">{c.headline}</div>}
              {c.primaryText && <p className="text-sm whitespace-pre-wrap">{c.primaryText}</p>}
              {c.description && <p className="text-sm text-muted-foreground">{c.description}</p>}
              {(c.cta || c.url) && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                  {c.cta && <Badge variant="outline">{c.cta}</Badge>}
                  {c.url && <span className="truncate">{c.url}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {snapshot.kind !== "DRAFT" && media.length > 0 && (
        <div className={cn("grid gap-4", media.length > 1 && "sm:grid-cols-2")}>
          {media.map((m) => (
            <figure key={m.id} className="space-y-1.5">
              {m.type === "VIDEO" ? (
                <video src={m.url} controls className="w-full rounded-xl border bg-black" preload="metadata" />
              ) : (
                <div
                  className={cn("relative overflow-hidden rounded-xl border bg-muted", pinMode && "cursor-crosshair ring-2 ring-primary/50")}
                  onClick={(e) => {
                    if (!pinMode || !onPin) return;
                    const box = e.currentTarget.getBoundingClientRect();
                    onPin({ mediaId: m.id, x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)) });
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.url} alt={m.name ?? "Creative"} className="block h-auto w-full select-none" draggable={false} />
                  {comments
                    .filter((c) => c.pin?.mediaId === m.id)
                    .map((c) => (
                      <span
                        key={c.id}
                        title={c.body}
                        className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-primary text-[11px] font-bold text-primary-foreground shadow-soft-2"
                        style={{ left: `${c.pin!.x * 100}%`, top: `${c.pin!.y * 100}%` }}
                      >
                        {numbers.get(c.id)}
                      </span>
                    ))}
                  {draftPin?.mediaId === m.id && (
                    <span
                      className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 animate-pulse items-center justify-center rounded-full border-2 border-white bg-foreground text-background shadow-soft-2"
                      style={{ left: `${draftPin.x * 100}%`, top: `${draftPin.y * 100}%` }}
                    >
                      <MapPin className="size-3" />
                    </span>
                  )}
                </div>
              )}
              {m.name && <figcaption className="truncate text-xs text-muted-foreground">{m.name}</figcaption>}
            </figure>
          ))}
        </div>
      )}

      {snapshot.page && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold">{snapshot.page.title}</span>
            {snapshot.page.url && (
              <a href={snapshot.page.url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline-offset-2 hover:underline">
                Live page
              </a>
            )}
          </div>
          {pageUrl ? (
            <iframe title={`Preview of ${snapshot.page.title}`} src={pageUrl} sandbox="" className="h-[70vh] w-full rounded-xl border bg-white" />
          ) : (
            <p className="text-sm text-muted-foreground">No preview for this page.</p>
          )}
        </div>
      )}

      {snapshot.budget && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="bg-sunken text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-semibold">Campaign</th>
                <th className="px-3 py-2 font-semibold">Change</th>
                <th className="px-3 py-2 text-right font-semibold">Daily budget now</th>
                <th className="px-4 py-2 text-right font-semibold">After</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {snapshot.budget.changes.map((c, i) => (
                <tr key={i}>
                  <td className="px-4 py-2.5 font-medium">{c.campaignName}</td>
                  <td className="px-3 py-2.5">{c.action}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.from != null ? money(c.from, snapshot.budget!.currency) : "–"}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{c.to != null ? money(c.to, snapshot.budget!.currency) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {snapshot.mediaPlan && <MediaPlanSnapshot plan={snapshot.mediaPlan} />}
    </div>
  );
}

/** A month's media plan (kind MEDIA_PLAN): one row per line, then the totals. */
function MediaPlanSnapshot({ plan }: { plan: NonNullable<ApprovalSnapshot["mediaPlan"]> }) {
  const c = plan.currency;
  const dash = (v: string | null) => v ?? "–";
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="px-4 pt-3 text-left text-xs font-semibold text-muted-foreground">
          Media plan for {monthLabel(plan.month)} · version {plan.version}
        </caption>
        <thead className="bg-sunken text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-semibold">Line</th>
            <th className="px-3 py-2 font-semibold">Goal</th>
            <th className="px-3 py-2 font-semibold">Dates</th>
            <th className="px-3 py-2 text-right font-semibold">Budget</th>
            <th className="px-3 py-2 text-right font-semibold">Leads</th>
            <th className="px-4 py-2 text-right font-semibold">Cost / lead</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {plan.lines.map((l, i) => (
            <tr key={i}>
              <td className="px-4 py-2.5 font-medium">{l.label}</td>
              <td className="px-3 py-2.5">{l.objective}</td>
              <td className="px-3 py-2.5 text-muted-foreground">{l.flight}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(l.budget, c)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{dash(l.plannedLeads != null ? String(l.plannedLeads) : null)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{dash(l.plannedCpl != null ? money(l.plannedCpl, c) : null)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t font-semibold">
          <tr>
            <td className="px-4 py-2.5" colSpan={3}>
              Total{plan.totals.plannedRoas != null ? ` · ${plan.totals.plannedRoas}× return planned` : ""}
            </td>
            <td className="px-3 py-2.5 text-right tabular-nums">{money(plan.totals.budget, c)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{dash(plan.totals.plannedLeads != null ? String(plan.totals.plannedLeads) : null)}</td>
            <td className="px-4 py-2.5 text-right tabular-nums">{dash(plan.totals.plannedCpl != null ? money(plan.totals.plannedCpl, c) : null)}</td>
          </tr>
        </tfoot>
      </table>
      {plan.notes && <p className="border-t px-4 py-3 text-sm whitespace-pre-wrap text-muted-foreground">{plan.notes}</p>}
    </div>
  );
}

/** Every ad of a campaign draft, as it will look on its main placements. */
function DraftPreview({ draft, media }: { draft: NonNullable<ApprovalSnapshot["draft"]>; media: NonNullable<ApprovalSnapshot["media"]> }) {
  const payload = draft.payload;
  if (!isBuilderDraft(payload)) return <p className="text-sm text-muted-foreground">This draft can&apos;t be previewed.</p>;
  const spec = builderSpec(payload.platform);
  const creatives = media.map((m) => ({ ...m, name: m.name ?? "", mimeType: "", sizeBytes: 0, tags: [], createdAt: "" })) as CreativeDTO[];
  const ads = payload.adGroups.flatMap((g) => g.ads.map((a) => ({ group: g, ad: a })));
  return (
    <div className="space-y-4">
      <div className="text-sm">
        <span className="font-semibold">{draft.name}</span>
        <span className="text-muted-foreground"> · {payload.adGroups.length} {spec.adGroup.label.toLowerCase()}{payload.adGroups.length === 1 ? "" : "s"} · {ads.length} {ads.length === 1 ? "ad" : "ads"}</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {ads.map(({ group, ad }) => {
          const p = previewDataFor(spec, payload, { level: "ad", groupKey: group.key, key: ad.key }, creatives, {}, draft.identityName);
          return (
            <div key={ad.key} className="surface-card space-y-2 p-3">
              <div className="truncate text-xs font-semibold text-muted-foreground">
                {String(group.values.name ?? spec.adGroup.label)} › {String(ad.values.name ?? "Ad")}
              </div>
              <PreviewPanel data={p.data} placements={spec.previews(p.ctx)} compact />
            </div>
          );
        })}
        {ads.length === 0 && <p className="text-sm text-muted-foreground">This campaign has no ads yet.</p>}
      </div>
    </div>
  );
}

export function ChangesList({ changes }: { changes: ApprovalChange[] }) {
  if (changes.length === 0) return null;
  return (
    <div className="rounded-xl border bg-info-soft/40 p-3.5">
      <div className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">What changed</div>
      <ul className="space-y-1.5 text-sm">
        {changes.map((c, i) => (
          <li key={i} className="min-w-0">
            <span className="font-medium">{c.field}: </span>
            {c.from && <span className="text-muted-foreground line-through decoration-destructive/60">{c.from}</span>}
            {c.from && c.to && <span className="text-muted-foreground"> → </span>}
            {c.to && <span>{c.to}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Comments in threads (replies under their comment), with pin numbers and decisions. */
export function ApprovalThread({
  comments,
  onReply,
  busy = false,
}: {
  comments: ApprovalCommentDTO[];
  /** Shows a Reply box under each top-level comment */
  onReply?: (parentId: string, body: string) => Promise<void>;
  busy?: boolean;
}) {
  const numbers = pinNumbers(comments);
  const top = comments.filter((c) => !c.parentId);
  if (top.length === 0) return <p className="text-sm text-muted-foreground">No comments yet.</p>;
  return (
    <ol className="space-y-3">
      {top.map((c) => (
        <li key={c.id} className="space-y-2">
          <Comment c={c} n={numbers.get(c.id)} />
          {comments
            .filter((r) => r.parentId === c.id)
            .map((r) => (
              <div key={r.id} className="ml-6 flex gap-2">
                <CornerDownRight className="mt-2.5 size-3.5 shrink-0 text-muted-foreground" />
                <Comment c={r} />
              </div>
            ))}
          {onReply && <ReplyBox busy={busy} onSend={(body) => onReply(c.id, body)} />}
        </li>
      ))}
    </ol>
  );
}

function Comment({ c, n }: { c: ApprovalCommentDTO; n?: number }) {
  return (
    <div className={cn("min-w-0 flex-1 rounded-xl border p-3", c.fromClient ? "bg-card" : "bg-sunken")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {n && <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">{n}</span>}
        <span className="font-semibold">{c.authorName}</span>
        <span className="text-muted-foreground">{c.fromClient ? "Client" : "Agency"} · v{c.version} · {dateTime(c.createdAt)}</span>
        {c.decision === "APPROVED" && (
          <Badge variant="success">
            <CheckCircle2 /> Approved
          </Badge>
        )}
        {c.decision === "CHANGES_REQUESTED" && (
          <Badge variant="destructive">
            <MessageSquareWarning /> Asked for changes
          </Badge>
        )}
      </div>
      <p className="mt-1.5 text-sm break-words whitespace-pre-wrap">{c.body}</p>
    </div>
  );
}

function ReplyBox({ onSend, busy }: { onSend: (body: string) => Promise<void>; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  if (!open) {
    return (
      <button type="button" className="ml-6 text-xs font-semibold text-primary hover:underline" onClick={() => setOpen(true)}>
        Reply
      </button>
    );
  }
  return (
    <div className="ml-6 space-y-2">
      <Textarea aria-label="Reply" rows={2} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} autoFocus />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy || !body.trim()}
          onClick={async () => {
            await onSend(body.trim());
            setBody("");
            setOpen(false);
          }}
        >
          Send reply
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
