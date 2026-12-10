"use client";

import { UTM_PRESETS, buildTaggedUrl, checkUtm, presetOf, type SiteUntaggedDTO, type UtmIssue, type UtmPlatform, type UtmTags } from "@ashniva/shared";
import { AlertTriangle, Check, Copy, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } else toast.error("Couldn't copy here", { description: "Select the address and copy it yourself." });
      }}
    >
      {done ? <Check className="text-success" /> : <Copy />}{done ? "Copied" : label}
    </Button>
  );
}

function IssueList({ issues }: { issues: UtmIssue[] }) {
  if (!issues.length) return <p className="flex items-center gap-1.5 text-[0.8125rem] text-success"><Check className="size-3.5" aria-hidden />Tags look good.</p>;
  return (
    <ul className="space-y-1">
      {issues.map((i, k) => (
        <li key={`${i.code}${k}`} className={cn("flex items-start gap-1.5 text-[0.8125rem]", i.severity === "error" ? "text-destructive" : "text-warning")}>
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="text-foreground">{i.message}</span>
        </li>
      ))}
    </ul>
  );
}

/** Pick where the ad runs, paste the page address, get the tagged address back. */
export function UtmBuilder({ title = "Tag builder", compact = false, initialUrl = "", initialPlatform = "meta_facebook" }: { title?: string; compact?: boolean; initialUrl?: string; initialPlatform?: UtmPlatform }) {
  const [platform, setPlatform] = useState<UtmPlatform>(initialPlatform);
  const [url, setUrl] = useState(initialUrl);
  const preset = presetOf(platform)!;
  const [custom, setCustom] = useState<Partial<UtmTags>>({});
  const tags: UtmTags = { ...preset.tags, ...custom };
  const result = useMemo(() => (url.trim() ? buildTaggedUrl(url, tags) : null), [url, tags.source, tags.medium, tags.campaign, tags.content, tags.term]); // eslint-disable-line react-hooks/exhaustive-deps
  const issues = useMemo(() => (result ? checkUtm(result) : []), [result]);
  const fields: [keyof UtmTags, string][] = [["source", "Source"], ["medium", "Medium"], ["campaign", "Campaign"], ["content", "Ad / creative"], ["term", "Keyword"]];
  return (
    <SectionCard rise title={title} description="Paste the page your ad sends people to. You get the same address with campaign tags, so every visit can be tied back to the ad.">
      <div className="space-y-3.5">
        <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
          <label className="space-y-1 text-[0.8125rem] font-medium">
            <span>Where the ad runs</span>
            <select aria-label="Ad platform" value={platform} onChange={(e) => { setPlatform(e.target.value as UtmPlatform); setCustom({}); }} className="h-10 w-full rounded-lg border border-input bg-card px-2 text-sm font-normal">
              {UTM_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-[0.8125rem] font-medium">
            <span>Landing page address</span>
            <Input aria-label="Landing page address" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.example.com/offer" />
          </label>
        </div>
        {!compact && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {fields.map(([k, label]) => (
              <label key={k} className="space-y-1 text-xs font-medium text-muted-foreground">
                <span>{label}</span>
                <Input aria-label={label} className="h-9 font-mono text-xs text-foreground" value={tags[k] ?? ""} onChange={(e) => setCustom((c) => ({ ...c, [k]: e.target.value }))} />
              </label>
            ))}
          </div>
        )}
        <p className="text-[0.8125rem] text-muted-foreground">{preset.note} Words in braces are filled in by the platform when the ad is shown.</p>
        {url.trim() && !result && <p className="text-[0.8125rem] text-destructive">That is not a web address. Start with https:// and the site name.</p>}
        {result && (
          <div className="space-y-2.5">
            <pre className="surface-sunken overflow-x-auto p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]" aria-label="Tagged address">{result}</pre>
            <div className="flex flex-wrap items-center gap-3">
              <CopyButton text={result} label="Copy address" />
            </div>
            <IssueList issues={issues} />
          </div>
        )}
      </div>
    </SectionCard>
  );
}

/** How much paid traffic arrives without a campaign tag, which pages it lands on, and which live ads need a fix. */
export function TagYourAdsCard({ data }: { data: SiteUntaggedDTO }) {
  const [fixing, setFixing] = useState<string | null>(null);
  const none = data.paidVisits === 0;
  const bad = data.untaggedShare >= 0.2;
  return (
    <div className="space-y-5">
      <SectionCard rise title="Tag your ads" description="Ads without campaign tags land in Direct or the wrong source, so you cannot tell which ad brought a lead.">
        <div className="space-y-4">
          {none ? (
            <p className="text-sm text-muted-foreground">No visits from ads in this period yet, so there is nothing to check.</p>
          ) : (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className={cn("text-3xl font-semibold tabular-nums", data.untaggedVisits === 0 ? "text-success" : bad ? "text-destructive" : "text-warning")}>{pct(data.untaggedShare)}</span>
              <span className="text-sm">of your paid visits have no campaign tag <span className="text-muted-foreground">({data.untaggedVisits.toLocaleString("en-IN")} of {data.paidVisits.toLocaleString("en-IN")})</span></span>
            </div>
          )}
          {data.pages.length > 0 && (
            <Table>
              <TableHeader><TableRow><TableHead>Page people landed on</TableHead><TableHead>Ad click from</TableHead><TableHead className="text-right">Untagged visits</TableHead><TableHead className="text-right">Of paid visits</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.pages.map((r) => (
                  <TableRow key={`${r.path}${r.clickIdType}`}>
                    <TableCell className="max-w-64 truncate font-medium">{r.path}</TableCell>
                    <TableCell>{CLICK_LABEL[r.clickIdType] ?? r.clickIdType}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.visits.toLocaleString("en-IN")}</TableCell>
                    <TableCell className="text-right tabular-nums">{pct(r.share)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {data.inconsistent.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-sm font-semibold">Same source, written differently</div>
              <ul className="space-y-1 text-[0.8125rem]">
                {data.inconsistent.map((x) => (
                  <li key={x.source} className="text-muted-foreground">
                    <span className="font-medium text-foreground">{x.source}</span> shows up as {x.spellings.map((s) => `"${s}"`).join(", ")}{x.mediums.length > 1 ? ` with mediums ${x.mediums.map((s) => `"${s}"`).join(", ")}` : ""} ({x.visits} visits). Pick one spelling so the report shows one row.
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </SectionCard>
      <SectionCard rise title="Live ads that need tags" description={data.adsChecked ? `${data.ads.length} of ${data.adsChecked} live ads that land on this site have tag problems.` : "Live ads with a link to this website are checked here."}>
        {!data.adsChecked ? (
          <EmptyState icon={Tag} title="No live ads land on this website" description="Connect an ad account, or use the tag builder below for ads you set up by hand." />
        ) : !data.ads.length ? (
          <EmptyState icon={Check} title="Every live ad is tagged" description="Their addresses carry a source, a medium and a campaign." />
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Ad</TableHead><TableHead>What is wrong</TableHead><TableHead className="text-right">Fix</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.ads.map((a) => (
                <TableRow key={a.adId} className="align-top">
                  <TableCell className="max-w-56"><div className="truncate font-medium">{a.adName}</div><div className="truncate text-xs text-muted-foreground" title={a.campaignName}>Campaign: {a.campaignName}</div><div className="truncate text-xs text-muted-foreground" title={a.adGroupName}>Ad group: {a.adGroupName}</div><div className="truncate text-xs text-muted-foreground">{a.path}</div></TableCell>
                  <TableCell><IssueList issues={a.issues} />{fixing === a.adId && a.suggestedUrl && <pre className="surface-sunken mt-2 overflow-x-auto p-2.5 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{a.suggestedUrl}</pre>}</TableCell>
                  <TableCell className="text-right">
                    {a.suggestedUrl ? (
                      <div className="flex flex-col items-end gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => setFixing(fixing === a.adId ? null : a.adId)}>{fixing === a.adId ? "Hide" : "Show fix"}</Button>
                        {fixing === a.adId && <CopyButton text={a.suggestedUrl} label="Copy fixed address" />}
                      </div>
                    ) : <span className="text-xs text-muted-foreground">Use the builder</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>
      <UtmBuilder />
    </div>
  );
}

const CLICK_LABEL: Record<string, string> = {
  gclid: "Google Ads (gclid)",
  fbclid: "Meta (fbclid)",
  msclkid: "Microsoft Ads (msclkid)",
  ttclid: "TikTok (ttclid)",
  li_fat_id: "LinkedIn (li_fat_id)",
  referrer: "An ad network (referrer)",
  "paid medium": "Paid medium, no campaign",
};
