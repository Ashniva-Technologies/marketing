"use client";

import type { AgentReview, AgentReviewDraft, PlacementPreview } from "@ashniva/shared";
import { AlertTriangle, CircleAlert, ExternalLink, Loader2, PenLine, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AdPlacement, fallbackPreview, normalizeAd } from "@/components/previews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AgentRegenerateBody } from "@/lib/campaign-agent-queries";
import { cn } from "@/lib/utils";
import { builderHref, platformColor, platformName } from "./agent-ui";

type Ad = AgentReviewDraft["adGroups"][number]["ads"][number];
type Selected = { draftId: string; adGroupKey: string; adKey: string };

const PLACEMENT: Record<string, PlacementPreview> = { META: "fb_feed", GOOGLE: "google_search_mobile" };

/** A draft's blocking problems: issues with level error, or a client approval that isn't approved yet. */
export const draftBlocked = (d: AgentReviewDraft) => d.issues.some((i) => i.level === "error") || (!!d.approval && d.approval.status !== "APPROVED");

const approvalLabel = (s: string) =>
  ({ PENDING: "Client approval baaki", APPROVED: "Client ne approve kiya", CANCELLED: "Approval cancel ho gayi", CHANGES_REQUESTED: "Client ne badlaav maange" })[s] ?? `Client approval: ${s.toLowerCase()}`;

/**
 * Review: Campaign → ad sets / ad groups → ads, each with Ashniva's "kyun?" note, a live preview of the picked ad,
 * issues left after auto-fix (with a link into the builder), and "Ek ad dobara likho" per ad.
 */
export function ReviewBoard({
  review,
  workspaceId,
  brand,
  canEdit,
  active,
  regenerating,
  onRegenerate,
}: {
  review: AgentReview;
  workspaceId: string;
  brand: string;
  canEdit: boolean;
  /** The run is at the review step (regenerate shows only then). */
  active: boolean;
  /** `${draftId}/${adGroupKey}/${adKey}` being rewritten, if any. */
  regenerating?: string | null;
  onRegenerate: (body: AgentRegenerateBody) => void;
}) {
  const first = review.drafts.flatMap((d) => d.adGroups.flatMap((g) => g.ads.map((a) => ({ draftId: d.draftId, adGroupKey: g.key, adKey: a.key }))))[0] ?? null;
  const [picked, setPicked] = useState<Selected | null>(null);
  const sel = picked ?? first;
  const selDraft = review.drafts.find((d) => d.draftId === sel?.draftId);
  const selAd = selDraft?.adGroups.find((g) => g.key === sel?.adGroupKey)?.ads.find((a) => a.key === sel?.adKey);
  const counts = review.drafts.reduce((c, d) => ({ groups: c.groups + d.adGroups.length, ads: c.ads + d.adGroups.reduce((n, g) => n + g.ads.length, 0) }), { groups: 0, ads: 0 });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="type-section-title">Review · sab draft hai, kuch live nahi</h2>
        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
          {review.drafts.length} campaigns, {counts.groups} ad sets/groups aur {counts.ads} ads. Ad par click karke preview dekho.
        </p>
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
          {review.drafts.map((d, di) => (
            <DraftTree
              key={d.draftId}
              draft={d}
              index={di}
              workspaceId={workspaceId}
              selected={sel}
              onSelect={setPicked}
              canEdit={canEdit && active}
              regenerating={regenerating}
              onRegenerate={onRegenerate}
            />
          ))}
        </div>
        {selDraft && selAd && (
          <motion.aside
            key={`${sel?.draftId}/${sel?.adKey}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex-[0_1_300px] self-start lg:sticky lg:top-20"
            aria-label="Ad preview"
          >
            <AdPreview draft={selDraft} ad={selAd} brand={brand} />
          </motion.aside>
        )}
      </div>
    </div>
  );
}

function DraftTree({
  draft,
  index,
  workspaceId,
  selected,
  onSelect,
  canEdit,
  regenerating,
  onRegenerate,
}: {
  draft: AgentReviewDraft;
  index: number;
  workspaceId: string;
  selected: Selected | null;
  onSelect: (s: Selected) => void;
  canEdit: boolean;
  regenerating?: string | null;
  onRegenerate: (body: AgentRegenerateBody) => void;
}) {
  const color = platformColor(draft.platform, index);
  const groupWord = draft.platform === "META" ? "Ad set" : "Ad group";
  return (
    <section className="flex flex-col gap-2 text-[0.8125rem]" aria-label={`${platformName(draft.platform)}: ${draft.campaign.name}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="text-sm font-extrabold" style={{ color }}>
          {platformName(draft.platform)} · {draft.campaign.name}
        </h3>
        <span className="text-muted-foreground">{draft.campaign.budget}</span>
        {draft.approval && (
          <Badge variant={draft.approval.status === "APPROVED" ? "success" : draft.approval.status === "PENDING" ? "warning" : "destructive"} dot>
            {approvalLabel(draft.approval.status)}
          </Badge>
        )}
        <Link href={builderHref(workspaceId, draft.draftId)} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          Builder mein kholo <ExternalLink className="size-3" aria-hidden />
        </Link>
      </div>
      {draft.campaign.why && <Why text={draft.campaign.why} />}

      {draft.issues.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label={`${platformName(draft.platform)} issues`}>
          {draft.issues.map((iss, k) => (
            <li key={k} className={cn("flex flex-wrap items-start gap-2 rounded-xl px-3 py-2", iss.level === "error" ? "bg-destructive-soft" : "bg-warning-soft")}>
              {iss.level === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />}
              <span className="min-w-0 flex-1">
                <span className="sr-only">{iss.level === "error" ? "Zaroori: " : "Dhyan dein: "}</span>
                {iss.message}
              </span>
              <Link href={builderHref(workspaceId, draft.draftId)} className="text-xs font-semibold text-primary-ink hover:underline">
                Builder mein theek karo
              </Link>
            </li>
          ))}
        </ul>
      )}

      <ol className="ml-3.5 flex flex-col gap-2.5 border-l-2 pl-3">
        {draft.adGroups.map((g, gi) => (
          <motion.li key={g.key} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + gi * 0.1 }} className="flex flex-col gap-1.5">
            <div>
              <b>
                {groupWord}: {g.name}
              </b>{" "}
              <span className="text-muted-foreground">{g.summary}</span>
            </div>
            {g.why && <Why text={g.why} />}
            <ul className="ml-3 flex flex-col gap-1.5">
              {g.ads.map((a) => {
                const key = `${draft.draftId}/${g.key}/${a.key}`;
                const isSel = selected?.draftId === draft.draftId && selected.adGroupKey === g.key && selected.adKey === a.key;
                const busy = regenerating === key;
                return (
                  <li key={a.key} className={cn("flex items-start gap-2 rounded-xl border px-2.5 py-2 transition-colors", isSel ? "border-primary/60 bg-primary-soft/50" : "bg-card")}>
                    <button
                      type="button"
                      className="min-w-0 flex-1 rounded-md text-left"
                      aria-pressed={isSel}
                      onClick={() => onSelect({ draftId: draft.draftId, adGroupKey: g.key, adKey: a.key })}
                    >
                      <span className="block truncate font-semibold">{a.headline || "Bina headline"}</span>
                      <span className="line-clamp-2 text-muted-foreground">{a.body}</span>
                    </button>
                    {canEdit && (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="shrink-0"
                        disabled={!!regenerating}
                        aria-label={`Ek ad dobara likho: ${a.headline || a.key}`}
                        onClick={() => onRegenerate({ draftId: draft.draftId, adGroupKey: g.key, adKey: a.key })}
                      >
                        {busy ? <Loader2 className="animate-spin" /> : <PenLine />}
                        <span className="hidden sm:inline">Dobara likho</span>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </motion.li>
        ))}
      </ol>
      {draft.issues.length === 0 && (
        <p className="inline-flex items-center gap-1.5 text-xs text-success">
          <ShieldCheck className="size-3.5" aria-hidden /> Saare checks pass
        </p>
      )}
    </section>
  );
}

function Why({ text }: { text: string }) {
  return (
    <p className="rounded-xl bg-warning-soft px-3 py-2 text-[0.8125rem] text-foreground">
      <span className="font-semibold">Kyun? </span>
      {text}
    </p>
  );
}

function AdPreview({ draft, ad, brand }: { draft: AgentReviewDraft; ad: Ad; brand: string }) {
  const normalized = useMemo(
    () => normalizeAd(fallbackPreview(draft.platform, { name: ad.headline, headline: ad.headline, body: ad.body, finalUrl: null, thumbnailUrl: ad.imageUrl }, brand)),
    [draft.platform, ad, brand],
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-center rounded-2xl bg-muted/60 px-2 py-4">
        <div className="w-full max-w-[300px]">
          <AdPlacement ad={normalized} placement={PLACEMENT[draft.platform] ?? "native_feed"} />
        </div>
      </div>
      {ad.cta && <p className="text-center text-xs text-muted-foreground">Button: {ad.cta}</p>}
      <p className="text-center text-[11px] text-muted-foreground">Preview andaze ka hai; platform final layout tay karta hai.</p>
    </div>
  );
}
