"use client";

import { VARIANT_COUNT_MAX, VARIANT_COUNT_MIN, type AdCopyVariant, type AdVariantsDTO, type CreativeDTO, type FatiguedAdDTO, type VariantDraftResponse, type VariantImageDTO } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BatteryLow, Check, Copy, ExternalLink, ImagePlus, Sparkles, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { PlatformIcon } from "@/components/platform-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sparkline } from "@/components/ui/sparkline";
import { api, apiUpload } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { toastError } from "@/lib/forms";
import { qk2, useAiStatus } from "@/lib/queries";
import { cn } from "@/lib/utils";

const LANGUAGES = ["English", "Hinglish", "Hindi"] as const;
const fatigueKey = (ws: string, campaignId?: string) => ["creative-fatigue", ws, campaignId ?? "all"] as const;

/**
 * Ads that are wearing out (CTR falling against their own first days, costs or frequency rising), with
 * "Make new variants": AI copy within the platform's limits that opens in the builder as a draft.
 * Renders nothing while no ad is tired.
 */
export function FatiguedAds({ campaignId }: { campaignId?: string }) {
  const { workspace } = useWorkspace();
  const q = useQuery({
    queryKey: fatigueKey(workspace.id, campaignId),
    queryFn: () => api<FatiguedAdDTO[]>(`/workspaces/${workspace.id}/creatives/fatigue`, { query: { campaignId } }),
    staleTime: 5 * 60_000,
  });
  const [variantsFor, setVariantsFor] = useState<FatiguedAdDTO | null>(null);
  if (!q.data?.length) return null;

  return (
    <section className="animate-rise overflow-hidden rounded-2xl border bg-card" aria-labelledby="tired-ads">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b px-5 py-4">
        <div>
          <h2 id="tired-ads" className="flex items-center gap-2 text-[0.9375rem] font-semibold">
            <BatteryLow className="size-4 text-warning" aria-hidden /> Tired ads
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning tabular">{q.data.length}</span>
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">People are clicking less than in these ads&apos; first days. Fresh copy usually brings the CTR back.</p>
        </div>
      </header>
      <ul className="divide-y">
        {q.data.map((a) => (
          <FatigueRow key={a.adId} ad={a} showCampaign={!campaignId} onVariants={() => setVariantsFor(a)} />
        ))}
      </ul>
      <VariantsDialog ad={variantsFor} onClose={() => setVariantsFor(null)} />
    </section>
  );
}

function FatigueRow({ ad, showCampaign, onVariants }: { ad: FatiguedAdDTO; showCampaign: boolean; onVariants: () => void }) {
  const { workspace, can } = useWorkspace();
  const ai = useAiStatus(workspace.id);
  const ctr = ad.signals.daily.map((d) => (d.ctr ?? 0) * 100);
  const pct = Math.round(Math.abs(ad.signals.ctrChange) * 100);
  return (
    <li className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_7rem_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <PlatformIcon platform={ad.platform} size="xs" />
          <span className="truncate text-sm font-semibold">{ad.adName}</span>
          <span className="shrink-0 text-xs text-muted-foreground">since {shortDate(ad.since)}</span>
        </div>
        {showCampaign && (
          <Link href={`/w/${workspace.id}/campaigns/${ad.campaignId}`} className="mt-0.5 block truncate text-xs text-muted-foreground hover:text-foreground">
            {ad.campaignName}
          </Link>
        )}
        <p className="mt-1 text-[0.8125rem] text-muted-foreground">{ad.reason}</p>
      </div>
      <div className="flex items-center gap-2 sm:flex-col sm:items-end sm:gap-0.5">
        <Sparkline data={ctr} tone="bad" className="h-8 w-28" />
        <span className="text-xs font-semibold text-destructive tabular">CTR −{pct}%</span>
      </div>
      {can("campaigns:edit") && ai.data?.available && (
        <Button size="sm" variant="outline" onClick={onVariants} className="justify-self-start sm:justify-self-end">
          <Sparkles /> Make new variants
        </Button>
      )}
    </li>
  );
}

function VariantsDialog({ ad, onClose }: { ad: FatiguedAdDTO | null; onClose: () => void }) {
  const { workspace, can } = useWorkspace();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [count, setCount] = useState(4);
  const [language, setLanguage] = useState<string>("English");
  const [angle, setAngle] = useState("");
  const [result, setResult] = useState<AdVariantsDTO | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<"write" | "draft" | null>(null);
  /** The image picked for each variant (generated or uploaded), by variant index. */
  const [images, setImages] = useState<Record<number, VariantImageDTO>>({});

  function close() {
    setResult(null);
    setPicked(new Set());
    setImages({});
    setAngle("");
    onClose();
  }

  async function write() {
    if (!ad) return;
    setBusy("write");
    try {
      const r = await api<AdVariantsDTO>(`/workspaces/${workspace.id}/creatives/fatigue/${ad.adId}/variants`, { method: "POST", body: { count, language, angle: angle.trim() || undefined } });
      setResult(r);
      setImages({});
      setPicked(new Set(r.variants.map((_, i) => i)));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
      void queryClient.invalidateQueries({ queryKey: qk2.aiStatus(workspace.id) });
    }
  }

  async function toDraft() {
    if (!ad || !result) return;
    setBusy("draft");
    try {
      const variants = result.variants.map((v, i) => ({ ...v, imageCreativeId: images[i]?.creativeId ?? null })).filter((_, i) => picked.has(i));
      const r = await api<VariantDraftResponse>(`/workspaces/${workspace.id}/creatives/fatigue/${ad.adId}/variants/draft`, { method: "POST", body: { variants } });
      router.push(r.href);
    } catch (err) {
      toastError(err);
      setBusy(null);
    }
  }

  const limit = (role: string) => result?.limits.find((l) => l.role === role);

  return (
    <Dialog open={!!ad} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New copy for “{ad?.adName}”</DialogTitle>
          <DialogDescription>
            AI writes fresh headlines and text from this ad and its landing page, within {ad ? ad.platform.charAt(0) + ad.platform.slice(1).toLowerCase() : "the platform"}&apos;s character limits. Nothing is published — picked variants open in the campaign builder as a draft.
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <div className="grid gap-4 sm:grid-cols-[8rem_10rem_1fr]">
            <div className="grid gap-1.5">
              <Label htmlFor="v-count">Variants</Label>
              <select id="v-count" value={count} onChange={(e) => setCount(Number(e.target.value))} className="h-9 rounded-md border bg-background px-2 text-sm">
                {Array.from({ length: VARIANT_COUNT_MAX - VARIANT_COUNT_MIN + 1 }, (_, i) => VARIANT_COUNT_MIN + i).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="v-lang">Language</Label>
              <select id="v-lang" value={language} onChange={(e) => setLanguage(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
                {LANGUAGES.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="v-angle">Direction (optional)</Label>
              <Input id="v-angle" value={angle} maxLength={300} onChange={(e) => setAngle(e.target.value)} placeholder="e.g. push free delivery, festive tone" />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {result.landingTitle && <p className="text-xs text-muted-foreground">Landing page: “{result.landingTitle}”</p>}
            {result.variants.map((v, i) => (
              <VariantCard
                key={i}
                v={v}
                checked={picked.has(i)}
                onToggle={() =>
                  setPicked((s) => {
                    const n = new Set(s);
                    if (n.has(i)) n.delete(i);
                    else n.add(i);
                    return n;
                  })
                }
                limits={{ headline: limit("headline")?.maxLength, primaryText: limit("primaryText")?.maxLength, description: limit("description")?.maxLength }}
                adId={ad!.adId}
                canGenerate={Boolean(result.imageGeneration) && can("campaigns:edit")}
                canUpload={can("campaigns:edit")}
                image={images[i] ?? null}
                onImage={(img) =>
                  setImages((m) => {
                    const n = { ...m };
                    if (img) n[i] = img;
                    else delete n[i];
                    return n;
                  })
                }
              />
            ))}
          </div>
        )}

        <DialogFooter>
          {!result ? (
            <Button onClick={write} loading={busy === "write"}>
              {busy !== "write" && <Sparkles />} Write variants
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setResult(null)} disabled={!!busy}>
                Start over
              </Button>
              {can("campaigns:edit") && (
                <Button onClick={toDraft} loading={busy === "draft"} disabled={!picked.size}>
                  {busy !== "draft" && <ExternalLink />} Open {picked.size} in builder as draft
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VariantCard({
  v,
  checked,
  onToggle,
  limits,
  adId,
  canGenerate,
  canUpload,
  image,
  onImage,
}: {
  v: AdCopyVariant;
  checked: boolean;
  onToggle: () => void;
  limits: Record<"headline" | "primaryText" | "description", number | undefined>;
  adId: string;
  canGenerate: boolean;
  canUpload: boolean;
  image: VariantImageDTO | null;
  onImage: (img: VariantImageDTO | null) => void;
}) {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [working, setWorking] = useState<"generate" | "upload" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const rows = (["headline", "primaryText", "description"] as const).filter((k) => v[k] && limits[k]);
  const label = { headline: "Headline", primaryText: "Primary text", description: "Description" } as const;

  async function generate() {
    setWorking("generate");
    try {
      onImage(await api<VariantImageDTO>(`/workspaces/${workspace.id}/creatives/fatigue/${adId}/variants/image`, { method: "POST", body: { prompt: v.imagePrompt } }));
      toast.success("Image ready", { description: "Saved to your creative library and added to this variant." });
    } catch (err) {
      toastError(err);
    } finally {
      setWorking(null);
      void queryClient.invalidateQueries({ queryKey: qk2.aiStatus(workspace.id) });
    }
  }

  async function upload(file: File) {
    setWorking("upload");
    try {
      const form = new FormData();
      form.append("files", file);
      const [c] = await apiUpload<CreativeDTO[]>(`/workspaces/${workspace.id}/creatives`, form);
      if (c) onImage({ creativeId: c.id, url: c.url, name: c.name, width: c.width, height: c.height });
    } catch (err) {
      toastError(err);
    } finally {
      setWorking(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className={cn("rounded-xl border p-3.5 transition-colors", checked ? "border-primary/50 bg-primary-soft/30" : "opacity-70")}>
      <label className="mb-2 flex cursor-pointer items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <input type="checkbox" checked={checked} onChange={onToggle} className="size-3.5 accent-[var(--primary)]" />
        {v.angle || "Variant"}
      </label>
      <dl className="grid gap-2">
        {rows.map((k) => (
          <div key={k}>
            <dt className="flex justify-between text-[11px] text-muted-foreground">
              <span>{label[k]}</span>
              <span className="tabular">
                {v[k].length}/{limits[k]}
              </span>
            </dt>
            <dd className={cn("text-sm", k === "headline" && "font-semibold")}>{v[k]}</dd>
          </div>
        ))}
      </dl>
      {v.imagePrompt && (
        <div className="mt-2.5 rounded-lg bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground">
          <p>
            <span className="font-semibold text-foreground">Image idea: </span>
            {v.imagePrompt}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => {
                void navigator.clipboard.writeText(v.imagePrompt);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy prompt"}
            </Button>
            {canGenerate && (
              <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={generate} loading={working === "generate"} disabled={!!working}>
                {working !== "generate" && <ImagePlus />} Generate image
              </Button>
            )}
            {canUpload && (
              <>
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => fileRef.current?.click()} loading={working === "upload"} disabled={!!working}>
                  {working !== "upload" && <Upload />} Upload your image
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  aria-label="Upload an image for this variant"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                  }}
                />
              </>
            )}
          </div>
          {!canGenerate && canUpload && <p className="mt-1.5">Paste the prompt into your image tool (or brief a designer), then upload the image here; it goes into the draft with this variant.</p>}
        </div>
      )}
      {image && (
        <div className="mt-2.5 flex items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- creative library URL, any host */}
          <img src={image.url} alt="" className="size-12 rounded object-cover" />
          <span className="min-w-0 flex-1 truncate text-xs">{image.name}</span>
          <button type="button" aria-label="Remove image from this variant" className="text-muted-foreground hover:text-foreground" onClick={() => onImage(null)}>
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
