"use client";

import { LANDING_SLUG, type LandingDomainDTO, type LandingOverviewDTO, type SitePropertyDTO } from "@ashniva/shared";
import { Copy, ExternalLink, Globe, LayoutTemplate, Plus, ShieldCheck, Trash2, UserRoundX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { copyText } from "@/lib/clipboard";
import { toastError } from "@/lib/forms";
import { useAbandoned, useLanding, useLandingMutations, useSitePrivacy } from "@/lib/landing-queries";
import { useSiteProperties } from "@/lib/site-queries";
import { NativeSelect } from "./native-select";

const slugify = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** Landing pages of a workspace: the pages, the public address, custom domains, abandoned forms and site privacy settings. */
export function LandingOverview({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const q = useLanding(workspaceId);
  const sites = useSiteProperties(workspaceId);
  if (q.isError) return <SectionCard><ErrorState message={q.error.message} onRetry={() => q.refetch()} /></SectionCard>;
  if (!q.data || !sites.data) return <LoadingState label="Loading landing pages" />;
  return (
    <div className="space-y-5">
      <PagesCard workspaceId={workspaceId} data={q.data} sites={sites.data} canEdit={canEdit} />
      <DomainsCard workspaceId={workspaceId} data={q.data} canEdit={canEdit} />
      <PrivacyCard workspaceId={workspaceId} sites={sites.data} canEdit={canEdit} />
      <AbandonedCard workspaceId={workspaceId} canEdit={canEdit} />
    </div>
  );
}

function PagesCard({ workspaceId, data, sites, canEdit }: { workspaceId: string; data: LandingOverviewDTO; sites: SitePropertyDTO[]; canEdit: boolean }) {
  const m = useLandingMutations(workspaceId);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [propertyId, setPropertyId] = useState<string>(sites[0]?.id ?? "");
  const [template, setTemplate] = useState<"lead" | "blank">("lead");
  const router = useRouter();
  const [address, setAddress] = useState(data.siteSlug);
  const create = () =>
    m.create.mutate(
      { title, slug: slug || slugify(title), propertyId: propertyId || null, template },
      {
        onSuccess: (p) => {
          toast.success("Page created");
          router.push(`/w/${workspaceId}/pages/${p.id}`);
        },
        onError: toastError,
      },
    );
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <SectionCard
      rise
      title="Landing pages"
      description="Fast pages with a lead form, built from blocks. Leads land in Leads with the source “Landing page”, with their UTM and click ids."
      action={canEdit && !creating ? <Button size="sm" onClick={() => setCreating(true)}><Plus />New page</Button> : undefined}
    >
      {creating && (
        <div className="mb-5 grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium">Page name<Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Diwali offer" autoFocus /></label>
          <label className="grid gap-1.5 text-sm font-medium">
            Address
            <Input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} placeholder={slugify(title) || "diwali-offer"} />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Tracked site (script, A/B tests, consent)
            <NativeSelect value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              <option value="">None</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.domain}</option>)}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Start from
            <NativeSelect value={template} onChange={(e) => setTemplate(e.target.value as "lead" | "blank")}>
              <option value="lead">Lead form page</option>
              <option value="blank">Blank page</option>
            </NativeSelect>
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button onClick={create} disabled={title.trim().length < 2 || m.create.isPending}>Create page</Button>
            <Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {data.pages.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title="No landing pages yet" description={canEdit ? "Make a page for an ad in a few minutes: a headline, a few reasons, a form." : "A manager can make pages here."} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Page</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Leads</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.pages.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link href={`/w/${workspaceId}/pages/${p.id}`} className="font-semibold hover:underline">{p.title}</Link>
                  <div className="text-xs text-muted-foreground">{p.path}</div>
                </TableCell>
                <TableCell>
                  <Badge variant={p.status === "published" ? "success" : "secondary"}>{p.status === "published" ? "Live" : "Draft"}</Badge>
                  {p.hasUnpublishedChanges && <Badge variant="warning" className="ml-1.5">Unpublished changes</Badge>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{p.submissions.toLocaleString("en-IN")}</TableCell>
                <TableCell className="text-right">
                  {p.status === "published" && (
                    <Button asChild variant="ghost" size="sm">
                      <a href={`${origin}${p.path}`} target="_blank" rel="noopener noreferrer"><ExternalLink />View</a>
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {canEdit && (
        <div className="mt-5 flex flex-wrap items-end gap-2 border-t pt-4">
          <label className="grid gap-1.5 text-sm font-medium">
            Pages address
            <span className="flex items-center gap-1 text-sm text-muted-foreground">
              {origin}/p/
              <Input className="h-8 w-48" value={address} onChange={(e) => setAddress(e.target.value.toLowerCase())} />
              /…
            </span>
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={address === data.siteSlug || !LANDING_SLUG.test(address) || m.siteSlug.isPending}
            onClick={() => m.siteSlug.mutate(address, { onSuccess: () => toast.success("Address changed. Old links stop working."), onError: toastError })}
          >
            Change
          </Button>
        </div>
      )}
    </SectionCard>
  );
}

function DomainsCard({ workspaceId, data, canEdit }: { workspaceId: string; data: LandingOverviewDTO; canEdit: boolean }) {
  const m = useLandingMutations(workspaceId);
  const [host, setHost] = useState("");
  return (
    <SectionCard rise title="Your own domain" description="Serve pages on a domain like offers.yourbrand.com: point a CNAME at us, then prove the domain is yours.">
      {data.domains.map((d) => <DomainRow key={d.id} d={d} workspaceId={workspaceId} pages={data.pages.filter((p) => p.status === "published")} canEdit={canEdit} />)}
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Input className="max-w-xs" value={host} onChange={(e) => setHost(e.target.value)} placeholder="offers.yourbrand.com" />
          <Button size="sm" disabled={host.length < 4 || m.addDomain.isPending} onClick={() => m.addDomain.mutate({ host, homePageId: null }, { onSuccess: () => setHost(""), onError: toastError })}>
            <Globe />Add domain
          </Button>
        </div>
      )}
    </SectionCard>
  );
}

function CopyLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="w-24 shrink-0 text-muted-foreground">{label}</span>
      <code className="rounded bg-muted px-2 py-0.5 text-xs break-all">{value}</code>
      <Button variant="ghost" size="icon-sm" aria-label={`Copy ${label}`} onClick={() => copyText(value).then((ok) => ok && toast.success("Copied"))}><Copy /></Button>
    </div>
  );
}

function DomainRow({ d, workspaceId, pages, canEdit }: { d: LandingDomainDTO; workspaceId: string; pages: LandingOverviewDTO["pages"]; canEdit: boolean }) {
  const m = useLandingMutations(workspaceId);
  const verify = (method: "txt" | "http") =>
    m.verifyDomain.mutate({ id: d.id, method }, { onSuccess: (r) => (r.verifiedAt ? toast.success("Domain verified") : toast.error(r.lastError ?? "Not verified yet")), onError: toastError });
  return (
    <div className="mb-3 grid gap-2 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{d.host}</span>
        {d.verifiedAt ? <Badge variant="success"><ShieldCheck />Verified</Badge> : <Badge variant="warning">Not verified</Badge>}
        {canEdit && <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Remove domain" onClick={() => m.removeDomain.mutate(d.id, { onError: toastError })}><Trash2 /></Button>}
      </div>
      <CopyLine label="CNAME" value={`${d.host} → ${d.cnameTarget}`} />
      {!d.verifiedAt && (
        <>
          <CopyLine label="TXT name" value={d.txtName} />
          <CopyLine label="TXT value" value={d.txtValue} />
          <p className="text-xs text-muted-foreground">Or, before moving the CNAME, put a file at http://{d.host}{d.httpPath} that contains the TXT value.</p>
          {d.lastError && <p className="text-xs text-destructive">{d.lastError}</p>}
          {canEdit && (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => verify("txt")} disabled={m.verifyDomain.isPending}>Check TXT record</Button>
              <Button size="sm" variant="outline" onClick={() => verify("http")} disabled={m.verifyDomain.isPending}>Check file</Button>
            </div>
          )}
        </>
      )}
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Home page</span>
        <NativeSelect className="max-w-xs" disabled={!canEdit} value={d.homePageId ?? ""} onChange={(e) => m.setHome.mutate({ id: d.id, homePageId: e.target.value || null }, { onError: toastError })}>
          <option value="">None</option>
          {pages.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </NativeSelect>
      </label>
    </div>
  );
}

function PrivacyCard({ workspaceId, sites, canEdit }: { workspaceId: string; sites: SitePropertyDTO[]; canEdit: boolean }) {
  const [siteId, setSiteId] = useState(sites[0]?.id);
  const q = useSitePrivacy(workspaceId, siteId);
  const m = useLandingMutations(workspaceId);
  if (!sites.length) return null;
  const save = (body: { partialCapture?: string; consentMode?: string }) => siteId && m.privacy.mutate({ propertyId: siteId, ...body }, { onSuccess: () => toast.success("Saved"), onError: toastError });
  return (
    <SectionCard rise title="Forms and consent" description="Per tracked site: catch abandoned forms, and pass visitors' cookie choices to Google (Consent Mode v2).">
      <div className="grid gap-4">
        <label className="grid max-w-sm gap-1.5 text-sm font-medium">
          Site
          <NativeSelect value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.domain}</option>)}
          </NativeSelect>
        </label>
        {q.data && (
          <>
            <label className="grid max-w-xl gap-1.5 text-sm font-medium">
              Abandoned forms
              <NativeSelect disabled={!canEdit} value={q.data.partialCapture} onChange={(e) => save({ partialCapture: e.target.value })}>
                <option value="off">Off</option>
                <option value="ours">Our landing page forms</option>
                <option value="all">Landing page forms and the site&apos;s own forms</option>
              </NativeSelect>
              <span className="text-xs font-normal text-muted-foreground">
                When a visitor types a phone number or email and leaves without sending, it becomes an “Abandoned form” lead for follow-up. Only after consent where the site asks for it; never passwords, card or OTP fields. These leads are not sent to ad platforms or counted in Lead ROI unless you promote them.
              </span>
            </label>
            <label className="grid max-w-xl gap-1.5 text-sm font-medium">
              Google Consent Mode v2
              <NativeSelect disabled={!canEdit} value={q.data.consentMode} onChange={(e) => save({ consentMode: e.target.value })}>
                <option value="off">Off</option>
                <option value="eea">Ask in the EEA, UK and Switzerland (denied there until accepted)</option>
                <option value="all">Ask everywhere (denied until accepted)</option>
              </NativeSelect>
            </label>
            {q.data.consentSnippet && (
              <div className="grid gap-1.5">
                <p className="text-sm">Put this in the site&apos;s &lt;head&gt;, <strong>before</strong> the Google tag or Tag Manager snippet. Landing pages get it automatically.</p>
                <pre className="max-h-48 overflow-auto rounded-lg bg-muted p-3 text-xs">{`<script>\n${q.data.consentSnippet}\n</script>`}</pre>
                <Button size="sm" variant="outline" className="w-fit" onClick={() => copyText(`<script>\n${q.data!.consentSnippet}\n</script>`).then((ok) => ok && toast.success("Copied"))}><Copy />Copy snippet</Button>
              </div>
            )}
          </>
        )}
      </div>
    </SectionCard>
  );
}

function AbandonedCard({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const q = useAbandoned(workspaceId);
  const m = useLandingMutations(workspaceId);
  if (!q.data?.length) return null;
  return (
    <SectionCard rise title="Abandoned forms" description="People who typed their number or email but did not send the form. Call them back; promote one to count it as a real lead.">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Contact</TableHead>
            <TableHead>Page</TableHead>
            <TableHead>When</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.data.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{[l.phone, l.email].filter(Boolean).join(" · ")}</TableCell>
              <TableCell className="text-muted-foreground">{l.fields.page?.[0] ?? "—"}</TableCell>
              <TableCell className="text-muted-foreground">{new Date(l.createdTime).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</TableCell>
              <TableCell className="text-right">
                {canEdit && <Button size="sm" variant="outline" onClick={() => m.promote.mutate(l.id, { onSuccess: () => toast.success("Now a lead"), onError: toastError })}><UserRoundX />Promote to lead</Button>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </SectionCard>
  );
}
