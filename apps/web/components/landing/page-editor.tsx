"use client";

import {
  LANDING_BLOCK_TYPES,
  LANDING_FIELD_TYPES,
  LANDING_FONTS,
  isSafeImageUrl,
  landingContentSchema,
  newBlockId,
  type LandingBlock,
  type LandingBlockType,
  type LandingContent,
  type LandingField,
  type LandingFormBlock,
  type LandingOverviewDTO,
  type LandingPageDTO,
} from "@ashniva/shared";
import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, FlaskConical, ImageUp, Monitor, Plus, Smartphone, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toastError } from "@/lib/forms";
import { useLandingMutations } from "@/lib/landing-queries";
import { useSiteProperties } from "@/lib/site-queries";
import { cn } from "@/lib/utils";
import { NativeSelect } from "./native-select";

const BLOCK_LABELS: Record<LandingBlockType, string> = {
  hero: "Hero",
  text: "Text",
  image: "Image",
  features: "Features",
  testimonials: "Testimonials",
  faq: "FAQ",
  form: "Form",
  cta: "Call to action",
  whatsapp: "WhatsApp button",
  call: "Call button",
};
const FIELD_LABELS: Record<LandingField["type"], string> = { name: "Name", phone: "Phone", email: "Email", select: "Choice list", text: "Text", consent: "Consent checkbox", hidden: "Hidden (from the address)" };

function blankBlock(type: LandingBlockType): LandingBlock {
  const id = newBlockId();
  switch (type) {
    case "hero":
      return { id, type, data: { heading: "Your headline", subheading: "", image: "", ctaLabel: "", ctaHref: "", align: "center" } };
    case "text":
      return { id, type, data: { heading: "", body: "Write something here." } };
    case "image":
      return { id, type, data: { src: "", alt: "", caption: "" } };
    case "features":
      return { id, type, data: { heading: "Why us", items: [{ title: "Benefit", body: "" }] } };
    case "testimonials":
      return { id, type, data: { heading: "What customers say", items: [{ quote: "Great service!", name: "A happy customer", role: "" }] } };
    case "faq":
      return { id, type, data: { heading: "Questions", items: [{ q: "A question?", a: "The answer." }] } };
    case "form":
      return {
        id,
        type,
        data: {
          heading: "Get in touch",
          submitLabel: "Send",
          successMessage: "Thank you! We will be in touch soon.",
          redirect: "",
          fields: [
            { name: "name", type: "name", label: "Your name", placeholder: "", required: true, options: [], param: null },
            { name: "phone", type: "phone", label: "Phone number", placeholder: "", required: true, options: [], param: null },
          ],
          otp: { enabled: false, channel: "sms", whatsappChannelId: null, template: null, language: null },
        },
      };
    case "cta":
      return { id, type, data: { heading: "Ready?", body: "", label: "Get started", href: "#form" } };
    case "whatsapp":
      return { id, type, data: { label: "Chat on WhatsApp", number: "", message: "" } };
    case "call":
      return { id, type, data: { label: "Call us", number: "" } };
  }
}

/** The page editor: blocks on the left, a live preview (desktop or phone) on the right. */
export function PageEditor({ workspaceId, page, overview, canEdit }: { workspaceId: string; page: LandingPageDTO; overview: LandingOverviewDTO; canEdit: boolean }) {
  const m = useLandingMutations(workspaceId);
  const sites = useSiteProperties(workspaceId);
  const [content, setContent] = useState<LandingContent>(page.content);
  const [saved, setSaved] = useState(JSON.stringify(page.content));
  const [selected, setSelected] = useState<string | null>(page.content.blocks[0]?.id ?? null);
  const [tab, setTab] = useState<"blocks" | "design" | "seo" | "test">("blocks");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [html, setHtml] = useState("");
  const dirty = JSON.stringify(content) !== saved;
  const check = useMemo(() => landingContentSchema.safeParse(content), [content]);
  const problem = check.success ? null : `${check.error.issues[0]?.path.join(" › ")}: ${check.error.issues[0]?.message}`;

  // Preview: re-rendered by the API (the same code that serves the page) half a second after the last change.
  const previewRef = useRef(m.preview);
  useEffect(() => {
    previewRef.current = m.preview;
  });
  useEffect(() => {
    if (!check.success) return;
    const t = setTimeout(() => previewRef.current.mutate({ id: page.id, content: check.data }, { onSuccess: (r) => setHtml(r.html) }), 500);
    return () => clearTimeout(t);
  }, [check, page.id]);

  const change = (fn: (c: LandingContent) => void) =>
    setContent((c) => {
      const next = structuredClone(c);
      fn(next);
      return next;
    });
  const setBlock = (id: string, fn: (b: LandingBlock) => void) => change((c) => { const b = c.blocks.find((x) => x.id === id); if (b) fn(b); });
  const move = (i: number, d: -1 | 1) => change((c) => { const [b] = c.blocks.splice(i, 1); c.blocks.splice(i + d, 0, b!); });

  const save = (then?: () => void) =>
    m.update.mutate({ id: page.id, content }, { onSuccess: (p) => { setSaved(JSON.stringify(p.content)); toast.success("Saved"); then?.(); }, onError: toastError });
  const publish = () => {
    const go = () => m.publish.mutate(page.id, { onSuccess: () => toast.success("Published"), onError: toastError });
    if (dirty) save(go);
    else go();
  };
  const current = m.publish.data?.id === page.id ? m.publish.data : m.unpublish.data?.id === page.id ? m.unpublish.data : page;
  const block = content.blocks.find((b) => b.id === selected);
  const live = typeof window !== "undefined" ? `${window.location.origin}${page.path}` : page.path;

  return (
    <div className="space-y-5">
      <PageHeader
        title={page.title}
        description={<span className="flex flex-wrap items-center gap-2">{page.path}<Badge variant={current.status === "published" ? "success" : "secondary"}>{current.status === "published" ? "Live" : "Draft"}</Badge>{dirty && <Badge variant="warning">Not saved</Badge>}</span>}
        actions={
          <>
            {current.status === "published" && <Button asChild variant="outline"><a href={live} target="_blank" rel="noopener noreferrer"><ExternalLink />View live</a></Button>}
            {canEdit && <Button variant="outline" disabled={!dirty || !!problem || m.update.isPending} onClick={() => save()}>Save</Button>}
            {canEdit && <Button disabled={!!problem || m.publish.isPending} onClick={publish}>{current.status === "published" ? "Publish changes" : "Publish"}</Button>}
            {canEdit && current.status === "published" && <Button variant="ghost" onClick={() => m.unpublish.mutate(page.id, { onSuccess: () => toast.success("Taken offline"), onError: toastError })}>Unpublish</Button>}
          </>
        }
      >
        <Link href={`/w/${workspaceId}/pages`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Landing pages</Link>
      </PageHeader>
      {problem && <p className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">{problem}</p>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-4">
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
            <TabsList>
              <TabsTrigger value="blocks">Blocks</TabsTrigger>
              <TabsTrigger value="design">Design</TabsTrigger>
              <TabsTrigger value="seo">SEO &amp; tracking</TabsTrigger>
              <TabsTrigger value="test">A/B test</TabsTrigger>
            </TabsList>
          </Tabs>

          {tab === "blocks" && (
            <>
              <SectionCard title="Blocks" description="Click a block to edit it. Use the arrows to reorder.">
                <ol className="grid gap-1.5">
                  {content.blocks.map((b, i) => (
                    <li key={b.id} className={cn("flex items-center gap-1 rounded-lg border px-2 py-1.5", selected === b.id && "border-primary bg-primary-soft")}>
                      <button type="button" className="min-w-0 flex-1 truncate text-left text-sm" onClick={() => setSelected(b.id)}>
                        <span className="font-semibold">{BLOCK_LABELS[b.type]}</span>
                        <span className="ml-2 text-muted-foreground">{"heading" in b.data && b.data.heading ? b.data.heading : "label" in b.data ? b.data.label : ""}</span>
                      </button>
                      {canEdit && (
                        <>
                          <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === content.blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label="Remove block" onClick={() => change((c) => { c.blocks.splice(i, 1); })}><Trash2 /></Button>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
                {canEdit && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {LANDING_BLOCK_TYPES.map((t) => (
                      <Button key={t} size="sm" variant="outline" onClick={() => { const b = blankBlock(t); change((c) => { c.blocks.push(b); }); setSelected(b.id); }}>
                        <Plus />{BLOCK_LABELS[t]}
                      </Button>
                    ))}
                  </div>
                )}
              </SectionCard>
              {block && (
                <SectionCard title={BLOCK_LABELS[block.type]} description={`Selector for A/B tests: [data-block="${block.id}"]`}>
                  <fieldset disabled={!canEdit} className="grid gap-3">
                    <BlockFields block={block} onChange={(fn) => setBlock(block.id, fn)} workspaceId={workspaceId} overview={overview} />
                  </fieldset>
                </SectionCard>
              )}
            </>
          )}

          {tab === "design" && (
            <SectionCard title="Brand" description="Colours, font and corners for the whole page.">
              <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2">
                {(["primary", "background", "text"] as const).map((k) => (
                  <label key={k} className="grid gap-1.5 text-sm font-medium capitalize">
                    {k === "primary" ? "Brand colour" : k}
                    <span className="flex gap-2">
                      <input type="color" className="h-9 w-12 rounded border" value={content.theme[k]} onChange={(e) => change((c) => { c.theme[k] = e.target.value; })} />
                      <Input value={content.theme[k]} onChange={(e) => change((c) => { c.theme[k] = e.target.value; })} />
                    </span>
                  </label>
                ))}
                <label className="grid gap-1.5 text-sm font-medium">
                  Font
                  <NativeSelect value={content.theme.font} onChange={(e) => change((c) => { c.theme.font = e.target.value as LandingContent["theme"]["font"]; })}>
                    {Object.entries(LANDING_FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
                  </NativeSelect>
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  Corners
                  <NativeSelect value={content.theme.radius} onChange={(e) => change((c) => { c.theme.radius = e.target.value as LandingContent["theme"]["radius"]; })}>
                    <option value="none">Square</option>
                    <option value="small">Slightly rounded</option>
                    <option value="large">Rounded</option>
                  </NativeSelect>
                </label>
              </fieldset>
            </SectionCard>
          )}

          {tab === "seo" && (
            <SeoPanel content={content} change={change} canEdit={canEdit} workspaceId={workspaceId} page={page} sites={sites.data ?? []} />
          )}

          {tab === "test" && <TestPanel workspaceId={workspaceId} page={current} overview={overview} content={content} canEdit={canEdit} />}
        </div>

        <div className="sticky top-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Preview</span>
            <div className="flex gap-1">
              <Button size="sm" variant={device === "desktop" ? "default" : "ghost"} onClick={() => setDevice("desktop")}><Monitor />Desktop</Button>
              <Button size="sm" variant={device === "mobile" ? "default" : "ghost"} onClick={() => setDevice("mobile")}><Smartphone />Phone</Button>
            </div>
          </div>
          <div className="flex justify-center rounded-2xl border bg-muted p-3">
            {/* sandbox="" : the preview never runs scripts or reaches the app */}
            <iframe title="Page preview" sandbox="" srcDoc={html} className={cn("h-[75vh] rounded-xl border bg-white shadow-sm transition-all", device === "mobile" ? "w-[375px]" : "w-full")} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** What is wrong with an image address, in words, before the page-wide error says it in code. */
export function imageAddressProblem(v: string): { tone: "error" | "warn"; text: string } | null {
  const value = v.trim();
  if (!value) return null;
  if (/^http:\/\//i.test(value)) return { tone: "error", text: "http:// addresses are blocked. Use an https:// address, or upload the image." };
  if (!isSafeImageUrl(value)) return { tone: "error", text: "Paste a full https:// address of a picture (like https://example.com/photo.jpg), or upload the image." };
  if (value.startsWith("https://") && !/\.(png|jpe?g|webp|gif|avif|svg)(\?|#|$)/i.test(value)) {
    return { tone: "warn", text: "This doesn't look like a direct link to a picture file (.jpg, .png, .webp, .gif). Links to a web page (Google Drive, Dropbox, Google Images) won't show. Use the image's own address, or upload it." };
  }
  return null;
}

function ImageField({ label, value, onChange, workspaceId }: { label: string; value: string; onChange: (v: string) => void; workspaceId: string }) {
  const m = useLandingMutations(workspaceId);
  const problem = imageAddressProblem(value);
  const [failed, setFailed] = useState<string | null>(null);
  const showThumb = !!value.trim() && problem?.tone !== "error";
  return (
    <Field label={label} hint="Upload an image, or paste an https:// address.">
      <span className="flex gap-2">
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://…" />
        <Button asChild variant="outline" size="sm">
          <label className="cursor-pointer">
            <ImageUp />Upload
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) m.upload.mutate(f, { onSuccess: (r) => onChange(r.url), onError: toastError });
              }}
            />
          </label>
        </Button>
      </span>
      {problem && <span className={`mt-1.5 block text-xs ${problem.tone === "error" ? "text-destructive" : "text-warning"}`} role={problem.tone === "error" ? "alert" : undefined}>{problem.text}</span>}
      {showThumb && failed !== value && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="" referrerPolicy="no-referrer" onError={() => setFailed(value)} className="mt-2 h-16 w-auto max-w-full rounded-md border bg-sunken object-contain" />
      )}
      {showThumb && failed === value && <span className="mt-1.5 block text-xs text-destructive" role="alert">This address didn&apos;t load as a picture. Check the link, or upload the image instead.</span>}
    </Field>
  );
}

type ItemKeys = { features: ["title", "body"]; testimonials: ["quote", "name", "role"]; faq: ["q", "a"] };
const ITEM_FIELDS: { [K in keyof ItemKeys]: { key: string; label: string; long?: boolean }[] } = {
  features: [{ key: "title", label: "Title" }, { key: "body", label: "Text", long: true }],
  testimonials: [{ key: "quote", label: "Quote", long: true }, { key: "name", label: "Name" }, { key: "role", label: "Role or city" }],
  faq: [{ key: "q", label: "Question" }, { key: "a", label: "Answer", long: true }],
};

function BlockFields({ block, onChange, workspaceId, overview }: { block: LandingBlock; onChange: (fn: (b: LandingBlock) => void) => void; workspaceId: string; overview: LandingOverviewDTO }) {
  const set = (key: string, value: unknown) => onChange((b) => { (b.data as Record<string, unknown>)[key] = value; });
  const d = block.data as Record<string, unknown>;
  const text = (key: string, label: string, hint?: string) => <Field label={label} hint={hint}><Input value={String(d[key] ?? "")} onChange={(e) => set(key, e.target.value)} /></Field>;
  const area = (key: string, label: string) => <Field label={label}><Textarea rows={4} value={String(d[key] ?? "")} onChange={(e) => set(key, e.target.value)} /></Field>;
  switch (block.type) {
    case "hero":
      return (
        <>
          {text("heading", "Headline")}
          {area("subheading", "Sub-headline")}
          <ImageField label="Image" value={block.data.image} onChange={(v) => set("image", v)} workspaceId={workspaceId} />
          {text("ctaLabel", "Button text")}
          {text("ctaHref", "Button link", "#form jumps to the form; or https://…, /path, tel:")}
          <Field label="Alignment"><NativeSelect value={block.data.align} onChange={(e) => set("align", e.target.value)}><option value="center">Centre</option><option value="left">Left</option></NativeSelect></Field>
        </>
      );
    case "text":
      return <>{text("heading", "Heading")}{area("body", "Text")}</>;
    case "image":
      return <><ImageField label="Image" value={block.data.src} onChange={(v) => set("src", v)} workspaceId={workspaceId} />{text("alt", "Description (for screen readers)")}{text("caption", "Caption")}</>;
    case "features":
    case "testimonials":
    case "faq": {
      const items = (block.data as { items: Record<string, string>[] }).items;
      const fields = ITEM_FIELDS[block.type];
      return (
        <>
          {text("heading", "Heading")}
          {items.map((it, i) => (
            <div key={i} className="grid gap-2 rounded-lg border p-3">
              {fields.map((f) =>
                f.long ? (
                  <Field key={f.key} label={f.label}><Textarea rows={2} value={it[f.key] ?? ""} onChange={(e) => onChange((b) => { (b.data as { items: Record<string, string>[] }).items[i]![f.key] = e.target.value; })} /></Field>
                ) : (
                  <Field key={f.key} label={f.label}><Input value={it[f.key] ?? ""} onChange={(e) => onChange((b) => { (b.data as { items: Record<string, string>[] }).items[i]![f.key] = e.target.value; })} /></Field>
                ),
              )}
              <Button variant="ghost" size="sm" className="w-fit" disabled={items.length <= 1} onClick={() => onChange((b) => { (b.data as { items: unknown[] }).items.splice(i, 1); })}><Trash2 />Remove</Button>
            </div>
          ))}
          <Button variant="outline" size="sm" className="w-fit" onClick={() => onChange((b) => { (b.data as { items: Record<string, string>[] }).items.push(Object.fromEntries(fields.map((f) => [f.key, ""]))); })}><Plus />Add</Button>
        </>
      );
    }
    case "form":
      return <FormFields block={block} onChange={onChange as (fn: (b: LandingFormBlock) => void) => void} overview={overview} />;
    case "cta":
      return <>{text("heading", "Heading")}{area("body", "Text")}{text("label", "Button text")}{text("href", "Button link", "#form, https://…, /path or tel:")}</>;
    case "whatsapp":
      return <>{text("label", "Button text")}{text("number", "WhatsApp number", "With country code, like +91 98765 43210")}{text("message", "Message the chat starts with")}</>;
    case "call":
      return <>{text("label", "Button text")}{text("number", "Phone number", "With country code")}</>;
  }
}

function FormFields({ block, onChange, overview }: { block: LandingFormBlock; onChange: (fn: (b: LandingFormBlock) => void) => void; overview: LandingOverviewDTO }) {
  const d = block.data;
  const setField = (i: number, patch: Partial<LandingField>) => onChange((b) => { Object.assign(b.data.fields[i]!, patch); });
  const otp = d.otp;
  return (
    <>
      <Field label="Heading"><Input value={d.heading} onChange={(e) => onChange((b) => { b.data.heading = e.target.value; })} /></Field>
      <div className="grid gap-2">
        <span className="text-sm font-semibold">Fields</span>
        {d.fields.map((f, i) => (
          <div key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
            <Field label="Type">
              <NativeSelect value={f.type} onChange={(e) => setField(i, { type: e.target.value as LandingField["type"] })}>
                {LANDING_FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_LABELS[t]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Key" hint="Stored with the lead, e.g. city"><Input value={f.name} onChange={(e) => setField(i, { name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} /></Field>
            {f.type !== "hidden" && <Field label="Label"><Input value={f.label} onChange={(e) => setField(i, { label: e.target.value })} /></Field>}
            {f.type !== "hidden" && f.type !== "consent" && <Field label="Placeholder"><Input value={f.placeholder} onChange={(e) => setField(i, { placeholder: e.target.value })} /></Field>}
            {f.type === "select" && <Field label="Choices" hint="One per line"><Textarea rows={3} value={f.options.join("\n")} onChange={(e) => setField(i, { options: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })} /></Field>}
            {f.type === "hidden" && <Field label="Filled from address parameter" hint="e.g. ref for ?ref=partner7"><Input value={f.param ?? ""} onChange={(e) => setField(i, { param: e.target.value })} /></Field>}
            <div className="flex items-center gap-3 sm:col-span-2">
              {f.type !== "hidden" && <label className="flex items-center gap-2 text-sm"><Switch checked={f.required} onCheckedChange={(v) => setField(i, { required: v })} />Required</label>}
              <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => onChange((b) => { const [x] = b.data.fields.splice(i, 1); b.data.fields.splice(i - 1, 0, x!); })}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-sm" aria-label="Remove field" className="ml-auto" onClick={() => onChange((b) => { b.data.fields.splice(i, 1); })}><Trash2 /></Button>
            </div>
          </div>
        ))}
        <Button variant="outline" size="sm" className="w-fit" onClick={() => onChange((b) => { b.data.fields.push({ name: `field_${b.data.fields.length + 1}`, type: "text", label: "Question", placeholder: "", required: false, options: [], param: null }); })}><Plus />Add field</Button>
        <p className="text-xs text-muted-foreground">UTM tags and ad click ids (gclid, fbclid…) are kept with every lead automatically. Spam protection (hidden trap field, timing, rate limits) is always on.</p>
      </div>
      <Field label="Button text"><Input value={d.submitLabel} onChange={(e) => onChange((b) => { b.data.submitLabel = e.target.value; })} /></Field>
      <Field label="Thank-you message"><Textarea rows={2} value={d.successMessage} onChange={(e) => onChange((b) => { b.data.successMessage = e.target.value; })} /></Field>
      <Field label="Or send people to (optional)" hint="A thank-you page: https://… or /path"><Input value={d.redirect} onChange={(e) => onChange((b) => { b.data.redirect = e.target.value; })} /></Field>
      <div className="grid gap-2 rounded-lg border p-3">
        <label className="flex items-center gap-2 text-sm font-semibold"><Switch checked={otp.enabled} onCheckedChange={(v) => onChange((b) => { b.data.otp.enabled = v; })} />Verify the phone number with a one-time code</label>
        {otp.enabled && (
          <>
            <Field label="Send the code by">
              <NativeSelect value={otp.channel} onChange={(e) => onChange((b) => { b.data.otp.channel = e.target.value as "sms" | "whatsapp"; })}>
                <option value="sms">SMS{overview.smsProvider ? ` (${overview.smsProvider})` : " (not set up on this server)"}</option>
                <option value="whatsapp">WhatsApp</option>
              </NativeSelect>
            </Field>
            {otp.channel === "whatsapp" && (
              <>
                <Field label="WhatsApp channel" hint="Set up under Settings › Alerts as a WhatsApp channel">
                  <NativeSelect value={otp.whatsappChannelId ?? ""} onChange={(e) => onChange((b) => { b.data.otp.whatsappChannelId = e.target.value || null; })}>
                    <option value="">Choose…</option>
                    {overview.whatsappChannels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </NativeSelect>
                </Field>
                <Field label="Authentication template" hint="An approved template of category Authentication with a copy-code button"><Input value={otp.template ?? ""} onChange={(e) => onChange((b) => { b.data.otp.template = e.target.value || null; })} placeholder="login_code" /></Field>
                <Field label="Template language"><Input value={otp.language ?? ""} onChange={(e) => onChange((b) => { b.data.otp.language = e.target.value || null; })} placeholder="en" /></Field>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

function SeoPanel({ content, change, canEdit, workspaceId, page, sites }: { content: LandingContent; change: (fn: (c: LandingContent) => void) => void; canEdit: boolean; workspaceId: string; page: LandingPageDTO; sites: { id: string; name: string; domain: string }[] }) {
  const m = useLandingMutations(workspaceId);
  const [propertyId, setPropertyId] = useState(page.propertyId ?? "");
  return (
    <SectionCard title="SEO, sharing and tracking">
      <fieldset disabled={!canEdit} className="grid gap-3">
        <Field label="Title in search and tabs" hint="Up to 70 characters"><Input value={content.seo.title} onChange={(e) => change((c) => { c.seo.title = e.target.value; })} /></Field>
        <Field label="Description" hint="Up to 200 characters"><Textarea rows={2} value={content.seo.description} onChange={(e) => change((c) => { c.seo.description = e.target.value; })} /></Field>
        <ImageField label="Share image (WhatsApp, Facebook…)" value={content.seo.ogImage} onChange={(v) => change((c) => { c.seo.ogImage = v; })} workspaceId={workspaceId} />
        <label className="flex items-center gap-2 text-sm"><Switch checked={content.seo.noindex} onCheckedChange={(v) => change((c) => { c.seo.noindex = v; })} />Hide from search engines (noindex)</label>
        <Field label="Tracked site" hint="Its script goes on the page: visits, A/B tests, abandoned forms and consent settings">
          <span className="flex gap-2">
            <NativeSelect value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              <option value="">None</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.domain}</option>)}
            </NativeSelect>
            <Button variant="outline" size="sm" disabled={propertyId === (page.propertyId ?? "")} onClick={() => m.update.mutate({ id: page.id, propertyId: propertyId || null }, { onSuccess: () => toast.success("Saved"), onError: toastError })}>Save</Button>
          </span>
        </Field>
        <label className="flex items-center gap-2 text-sm"><Switch checked={content.settings.consentBanner} onCheckedChange={(v) => change((c) => { c.settings.consentBanner = v; })} />Ask visitors for consent (cookie banner) before tracking</label>
        <Field label="Google tag ID (optional)" hint="G-… or AW-…; loaded after the Consent Mode defaults"><Input value={content.settings.googleTagId ?? ""} onChange={(e) => change((c) => { c.settings.googleTagId = e.target.value.trim().toUpperCase() || null; })} /></Field>
        <Field label="Google Tag Manager ID (optional)" hint="GTM-…"><Input value={content.settings.gtmId ?? ""} onChange={(e) => change((c) => { c.settings.gtmId = e.target.value.trim().toUpperCase() || null; })} /></Field>
      </fieldset>
    </SectionCard>
  );
}

function TestPanel({ workspaceId, page, overview, content, canEdit }: { workspaceId: string; page: LandingPageDTO; overview: LandingOverviewDTO; content: LandingContent; canEdit: boolean }) {
  const m = useLandingMutations(workspaceId);
  const [name, setName] = useState("Headline test");
  const [mode, setMode] = useState<"page" | "copy">("copy");
  const [variantPageId, setVariantPageId] = useState("");
  const [blockId, setBlockId] = useState(content.blocks[0]?.id ?? "");
  const [part, setPart] = useState<"heading" | "button">("heading");
  const [value, setValue] = useState("");
  const [weight, setWeight] = useState(50);
  const others = overview.pages.filter((p) => p.id !== page.id && p.status === "published" && p.propertyId === page.propertyId);
  if (!page.propertyId || page.status !== "published")
    return <SectionCard title="A/B test" description="Link the page to a tracked site and publish it, then test a new headline or a whole other page here." />;
  const create = (start: boolean) =>
    m.experiment.mutate(
      { id: page.id, name, goal: "form_submit", weight, ...(mode === "page" ? { variantPageId } : { changes: [{ blockId, part, value }] }) },
      {
        onSuccess: (x) => {
          if (start) m.startExperiment.mutate({ propertyId: x.propertyId, id: x.id }, { onSuccess: () => toast.success("Test running. Results are under Site analytics › Experiments."), onError: toastError });
          else toast.success("Test saved as a draft under Site analytics › Experiments.");
        },
        onError: toastError,
      },
    );
  return (
    <SectionCard title="A/B test" description="Visitors are split by a hash of their id, so each always sees the same version. The goal is a sent form.">
      <fieldset disabled={!canEdit} className="grid gap-3">
        <Field label="Test name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Variant B">
          <NativeSelect value={mode} onChange={(e) => setMode(e.target.value as "page" | "copy")}>
            <option value="copy">This page with a different heading or button</option>
            <option value="page">Another landing page</option>
          </NativeSelect>
        </Field>
        {mode === "page" ? (
          <Field label="Page" hint="Published and linked to the same site">
            <NativeSelect value={variantPageId} onChange={(e) => setVariantPageId(e.target.value)}>
              <option value="">Choose…</option>
              {others.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </NativeSelect>
          </Field>
        ) : (
          <>
            <Field label="Block">
              <NativeSelect value={blockId} onChange={(e) => setBlockId(e.target.value)}>
                {content.blocks.map((b) => <option key={b.id} value={b.id}>{BLOCK_LABELS[b.type]}{"heading" in b.data && b.data.heading ? `: ${b.data.heading}` : ""}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Change">
              <NativeSelect value={part} onChange={(e) => setPart(e.target.value as "heading" | "button")}>
                <option value="heading">Heading</option>
                <option value="button">Button text</option>
              </NativeSelect>
            </Field>
            <Field label="New text"><Input value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          </>
        )}
        <Field label={`Share of visitors who see B: ${weight}%`}><input type="range" min={10} max={90} step={5} value={weight} onChange={(e) => setWeight(Number(e.target.value))} /></Field>
        <div className="flex gap-2">
          <Button onClick={() => create(true)} disabled={m.experiment.isPending || (mode === "page" ? !variantPageId : !value.trim())}><FlaskConical />Start test</Button>
          <Button variant="outline" onClick={() => create(false)} disabled={m.experiment.isPending || (mode === "page" ? !variantPageId : !value.trim())}>Save as draft</Button>
        </div>
      </fieldset>
    </SectionCard>
  );
}
