"use client";

import { SITE_PROXY_HEADER, SITE_VISITOR_COOKIE, type SiteFilteredDTO, type SitePropertyDTO, type SiteServerSideDTO, type UpdateSiteServerSideInput } from "@ashniva/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { api } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { useDateRange } from "@/lib/date-range";
import { toastError } from "@/lib/forms";

const base = (ws: string, id: string) => `/workspaces/${ws}/site/properties/${id}`;

function useServerSide(ws: string, propertyId: string) {
  return useQuery({ queryKey: ["site-server-side", ws, propertyId], queryFn: () => api<SiteServerSideDTO>(`${base(ws, propertyId)}/server-side`) });
}

function useServerSideMutations(ws: string, propertyId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["site-server-side", ws, propertyId] });
  return {
    save: useMutation({ mutationFn: (body: UpdateSiteServerSideInput) => api<SiteServerSideDTO>(`${base(ws, propertyId)}/server-side`, { method: "PATCH", body }), onSuccess: refresh }),
    rotate: useMutation({ mutationFn: () => api<{ secret: string }>(`${base(ws, propertyId)}/server-side/secret`, { method: "POST" }), onSuccess: refresh }),
    revoke: useMutation({ mutationFn: () => api(`${base(ws, propertyId)}/server-side/secret`, { method: "DELETE" }), onSuccess: refresh }),
    rotateProxy: useMutation({ mutationFn: () => api<{ secret: string }>(`${base(ws, propertyId)}/server-side/proxy-secret`, { method: "POST" }), onSuccess: refresh }),
    revokeProxy: useMutation({ mutationFn: () => api(`${base(ws, propertyId)}/server-side/proxy-secret`, { method: "DELETE" }), onSuccess: refresh }),
  };
}

export function useSiteFiltered(ws: string, propertyId: string | undefined) {
  const { from, to, ready } = useDateRange();
  return useQuery({
    queryKey: ["site-filtered", ws, propertyId, from, to],
    queryFn: () => api<SiteFilteredDTO>(`${base(ws, propertyId!)}/filtered`, { query: { from, to } }),
    enabled: ready && !!propertyId,
  });
}

const lines = (v: string) => v.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

/**
 * The four ready-made proxy setups. `path` is like "/_a", `upstream` like "https://app.example.com/api", and
 * `proxySecret` the site's proxy secret (a placeholder until one is made): the proxy sends it in X-Ashniva-Proxy so
 * the visitor's address it forwards is believed. Next.js / Vercel rewrites can't add a header, so there the visitor
 * address stays unknown.
 */
export function proxySnippets(path: string, upstream: string, proxySecret = "<your proxy secret>") {
  const host = new URL(upstream).host;
  const p = path.replace(/\/+$/, "");
  const re = `^${p}/(a\\.js|r\\.js|collect.*)$`;
  return {
    nginx: `# Inside the server { } block for your site
location ~ ${re} {
  resolver 1.1.1.1 valid=300s;
  proxy_pass ${upstream}/$1$is_args$args;
  proxy_set_header Host ${host};
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header ${SITE_PROXY_HEADER} "${proxySecret}";
  proxy_ssl_server_name on;
}`,
    cloudflare: `// Cloudflare Worker, with the route  yourdomain.com${p}/*
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const rest = url.pathname.slice(${p.length + 1});
    if (!/^(a\\.js|r\\.js|collect(\\/.*)?)$/.test(rest)) return new Response("Not found", { status: 404 });
    const headers = new Headers(request.headers);
    headers.set("X-Forwarded-For", request.headers.get("CF-Connecting-IP") || "");
    // Keep the secret in a Worker secret (wrangler secret put ASHNIVA_PROXY) rather than in code if you can.
    headers.set("${SITE_PROXY_HEADER}", "${proxySecret}");
    headers.delete("Host");
    return fetch("${upstream}/" + rest + url.search, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      redirect: "manual",
    });
  },
};`,
    vercel: `// next.config.js (Vercel or any Next.js host). For other Vercel projects, put the same
// list under "rewrites" in vercel.json.
// Rewrites can't add the ${SITE_PROXY_HEADER} header, so the visitor's IP address stays unknown
// here: visits and the first-party cookie work, IP exclusions and burst filtering don't, and
// Meta gets no IP address. Use Nginx, Apache or a Cloudflare Worker in front if you need those.
module.exports = {
  async rewrites() {
    return [
      { source: "${p}/a.js", destination: "${upstream}/a.js" },
      { source: "${p}/r.js", destination: "${upstream}/r.js" },
      { source: "${p}/collect", destination: "${upstream}/collect" },
      { source: "${p}/collect/:path*", destination: "${upstream}/collect/:path*" },
    ];
  },
};`,
    apache: `# Needs mod_proxy, mod_proxy_http, mod_headers and mod_ssl (mod_proxy adds X-Forwarded-For itself)
SSLProxyEngine on
ProxyPreserveHost Off
<LocationMatch "${re}">
  RequestHeader set ${SITE_PROXY_HEADER} "${proxySecret}"
</LocationMatch>
ProxyPassMatch "${re}" "${upstream}/$1"`,
  };
}

type Server = "nginx" | "cloudflare" | "vercel" | "apache";
const SERVERS: { id: Server; label: string }[] = [
  { id: "nginx", label: "Nginx" },
  { id: "cloudflare", label: "Cloudflare Worker" },
  { id: "vercel", label: "Vercel / Next.js" },
  { id: "apache", label: "Apache" },
];

function CopyBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <pre className="surface-sunken max-h-72 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre">{text}</pre>
      <Button variant="outline" size="sm" onClick={async () => { if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } else toast.error("Couldn't copy here", { description: "Select the text and copy it yourself." }); }}>
        {copied ? <Check className="text-success" /> : <Copy />}{copied ? "Copied" : label}
      </Button>
    </div>
  );
}

/** "Server-side tracking" on the Install & goals tab. */
export function ServerSideCard({ workspaceId, property, canManage }: { workspaceId: string; property: SitePropertyDTO; canManage: boolean }) {
  const settings = useServerSide(workspaceId, property.id);
  const { save, rotate, revoke, rotateProxy, revokeProxy } = useServerSideMutations(workspaceId, property.id);
  const data = settings.data;
  const [path, setPath] = useState<string | null>(null);
  const [server, setServer] = useState<Server>("nginx");
  const [proxies, setProxies] = useState<string | null>(null);
  const [referrers, setReferrers] = useState<string | null>(null);
  const [ips, setIps] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [proxySecret, setProxySecret] = useState<string | null>(null);

  const origin = typeof window === "undefined" ? "https://app.example.com" : window.location.origin;
  const upstream = `${origin}/api`;
  const pathValue = path ?? data?.firstPartyPath ?? "/_a";
  const pathOk = /^\/[A-Za-z0-9_-]{1,30}$/.test(pathValue);
  const snippets = proxySnippets(pathOk ? pathValue : "/_a", upstream, proxySecret ?? undefined);
  const tag = `<script async src="${pathOk ? pathValue : "/_a"}/a.js?k=${property.publicKey}" data-endpoint="${pathOk ? pathValue : "/_a"}" data-key="${property.publicKey}"></script>`;
  const proxiesValue = proxies ?? data?.trustedProxies.join("\n") ?? "";
  const referrersValue = referrers ?? data?.excludedReferrers.join("\n") ?? "";
  const ipsValue = ips ?? data?.excludedIps.join("\n") ?? "";
  const saveWith = (body: UpdateSiteServerSideInput, done: () => void, message = "Saved") => save.mutate(body, { onSuccess: () => { done(); toast.success(message); }, onError: toastError });
  const curl = `curl -X POST ${origin}/api/collect/server \\
  -H "Authorization: Bearer ${secret ?? "ss_live_…"}" \\
  -H "Content-Type: application/json" \\
  -d '{"events":[{"type":"lead","url":"https://${property.domain}/thank-you","visitorId":"<${SITE_VISITOR_COOKIE} cookie>","ip":"<visitor IP>","userAgent":"<visitor user agent>","email":"riya@example.com","eventId":"<same id as the pixel>"}]}'`;

  return (
    <SectionCard rise title="Server-side tracking" description="Count the visits ad blockers and Safari's tracking limits hide, send website conversions to Meta from the server, and keep bots out of the numbers." className="lg:col-span-2">
      <div className="space-y-6">
        <section className="space-y-2.5">
          <div className="text-sm font-medium">1. First-party mode</div>
          <p className="text-[0.8125rem] text-muted-foreground">Serve the script and its events from a path on {property.domain} itself. Your web server passes that path on to us, so blockers see a request to your own site, and the visitor id is kept in a cookie your domain sets (13 months, HttpOnly) instead of browser storage Safari clears after 7 days.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Path on your site" className="w-32 font-mono" value={pathValue} disabled={!canManage} onChange={(e) => setPath(e.target.value)} />
            {canManage && <Button variant="outline" size="sm" disabled={!pathOk || pathValue === (data?.firstPartyPath ?? "") || save.isPending} onClick={() => saveWith({ firstPartyPath: pathValue }, () => setPath(null))}>Save path</Button>}
            {!pathOk && <span className="text-[0.8125rem] text-destructive">Use one short path segment, like /_a</span>}
          </div>
          <div role="tablist" aria-label="Your web server" className="flex flex-wrap gap-1.5">
            {SERVERS.map((x) => (
              <Button key={x.id} role="tab" aria-selected={server === x.id} size="sm" variant={server === x.id ? "default" : "outline"} onClick={() => setServer(x.id)}>{x.label}</Button>
            ))}
          </div>
          <CopyBlock text={snippets[server]} label="Copy setup" />
          <p className="text-[0.8125rem] text-muted-foreground">Then use this tag instead of the usual one:</p>
          <CopyBlock text={tag} label="Copy tag" />
        </section>

        <section className="space-y-2">
          <div className="text-sm font-medium">Your proxy&apos;s secret</div>
          <p className="text-[0.8125rem] text-muted-foreground">Through a proxy, every visit seems to come from the proxy. The setups above send this secret in the <code>{SITE_PROXY_HEADER}</code> header, and only then is the visitor address the proxy forwards used, so nobody else can fake one. Make the secret, then copy the setup again: it has the secret in it. Next.js / Vercel rewrites can&apos;t send it, so there the visitor address stays unknown (visits still count; IP filtering is skipped).</p>
          {proxySecret ? (
            <div className="space-y-2">
              <CopyBlock text={proxySecret} label="Copy proxy secret" />
              <p className="text-[0.8125rem] text-muted-foreground">It is in the setup above now. Copy it before you leave: only a scrambled version is kept.</p>
            </div>
          ) : (
            <p className="text-sm">{data?.proxySecretReady ? "A proxy secret is set." : "No proxy secret yet."}</p>
          )}
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={rotateProxy.isPending} onClick={() => { if (!data?.proxySecretReady || window.confirm("Make a new proxy secret? Until your proxy sends the new one, visitor addresses are unknown.")) rotateProxy.mutate(undefined, { onSuccess: (r) => setProxySecret(r.secret), onError: toastError }); }}>{data?.proxySecretReady ? "Replace proxy secret" : "Create proxy secret"}</Button>
              {data?.proxySecretReady && <Button variant="ghost" size="sm" disabled={revokeProxy.isPending} onClick={() => { if (window.confirm("Remove the proxy secret? Visitor addresses through your proxy become unknown.")) revokeProxy.mutate(undefined, { onSuccess: () => { setProxySecret(null); toast.success("Proxy secret removed"); }, onError: toastError }); }}>Remove proxy secret</Button>}
            </div>
          )}
          <p className="text-[0.8125rem] text-muted-foreground">Or, if your proxy has fixed IP addresses of its own, list them or their ranges here instead.</p>
          <textarea aria-label="Trusted proxy addresses" rows={2} className="w-full rounded-lg border border-input bg-card p-2.5 font-mono text-xs" value={proxiesValue} disabled={!canManage} onChange={(e) => setProxies(e.target.value)} placeholder={"203.0.113.10\n198.51.100.0/24"} />
          {canManage && <Button variant="outline" size="sm" disabled={save.isPending || proxies === null} onClick={() => saveWith({ trustedProxies: lines(proxiesValue) }, () => setProxies(null))}>Save addresses</Button>}
        </section>

        <section className="space-y-2">
          <div className="text-sm font-medium">2. Events from your server</div>
          <p className="text-[0.8125rem] text-muted-foreground">Your backend can send pageviews, leads and purchases it sees, with the visitor&apos;s <code>{SITE_VISITOR_COOKIE}</code> cookie, IP address and browser. They are counted like the script&apos;s, and reach Meta below. Keep the secret on your server only.</p>
          {secret ? (
            <div className="space-y-2">
              <CopyBlock text={secret} label="Copy secret" />
              <p className="text-[0.8125rem] text-muted-foreground">Copy it now. Only a scrambled version is kept, so it cannot be shown again.</p>
            </div>
          ) : (
            <p className="text-sm">{data?.secretReady ? "A server secret is set." : "No server secret yet."}</p>
          )}
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={rotate.isPending} onClick={() => { if (!data?.secretReady || window.confirm("Make a new secret? The current one stops working at once.")) rotate.mutate(undefined, { onSuccess: (r) => setSecret(r.secret), onError: toastError }); }}>{data?.secretReady ? "Replace secret" : "Create secret"}</Button>
              {data?.secretReady && <Button variant="ghost" size="sm" disabled={revoke.isPending} onClick={() => { if (window.confirm("Turn off server events? The secret stops working at once.")) revoke.mutate(undefined, { onSuccess: () => { setSecret(null); toast.success("Server secret removed"); }, onError: toastError }); }}>Remove secret</Button>}
            </div>
          )}
          <CopyBlock text={curl} label="Copy example" />
        </section>

        <section className="space-y-2">
          <div className="text-sm font-medium">3. Meta Conversions API</div>
          <label className="flex items-start gap-2.5 text-sm">
            <input className="mt-1" type="checkbox" checked={!!data?.metaWebsiteEvents} disabled={!canManage || !data || save.isPending || (!data.metaDestinationEnabled && !data.metaWebsiteEvents)} onChange={(e) => saveWith({ metaWebsiteEvents: e.target.checked }, () => undefined, e.target.checked ? "Website events will go to Meta" : "Website events to Meta are off")} />
            <span><span className="font-medium">Send website events to Meta.</span> Leads, purchases, sign-ups and taps on call or WhatsApp links go to your Meta dataset from the server, with the visitor&apos;s hashed email or phone, Meta&apos;s browser ids and click id. Pass the same id to the pixel and to us, as <code>fbq(&quot;track&quot;, &quot;Lead&quot;, {"{}"}, {"{ eventID: id }"})</code> and <code>ashniva(&quot;event&quot;, &quot;lead&quot;, {"{ eid: id }"})</code>, so Meta counts it once.</span>
          </label>
          {data && !data.metaDestinationEnabled && <p className="text-[0.8125rem] text-muted-foreground">Turn on Meta in <Link className="underline" href={`/w/${workspaceId}/conversions`}>Conversions API</Link> first.</p>}
          {data?.metaWebsiteEvents && <p className="text-[0.8125rem] text-muted-foreground">{data.metaEvents7d.toLocaleString("en-IN")} website event{data.metaEvents7d === 1 ? "" : "s"} from this site for Meta in the last 7 days.</p>}
        </section>

        <section className="space-y-2">
          <div className="text-sm font-medium">Bots and spam</div>
          <p className="text-[0.8125rem] text-muted-foreground">Known crawlers, automated browsers, bursts from one address and referrer spam are always left out and counted on the Overview. Leave out more here: referring sites, and your team&apos;s own IP addresses.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <textarea aria-label="Excluded referrers" rows={3} className="w-full rounded-lg border border-input bg-card p-2.5 font-mono text-xs" value={referrersValue} disabled={!canManage} onChange={(e) => setReferrers(e.target.value)} placeholder={"spam-site.com\nfree-traffic.example"} />
            <textarea aria-label="Excluded IP addresses" rows={3} className="w-full rounded-lg border border-input bg-card p-2.5 font-mono text-xs" value={ipsValue} disabled={!canManage} onChange={(e) => setIps(e.target.value)} placeholder={"203.0.113.7\n198.51.100.0/24"} />
          </div>
          {canManage && <Button variant="outline" size="sm" disabled={save.isPending || (referrers === null && ips === null)} onClick={() => saveWith({ excludedReferrers: lines(referrersValue), excludedIps: lines(ipsValue) }, () => { setReferrers(null); setIps(null); })}>Save filters</Button>}
        </section>
      </div>
    </SectionCard>
  );
}

/** "N bot visits filtered" under the Overview, for the chosen dates. Nothing when none were. */
export function BotFilteredNote({ workspaceId, propertyId }: { workspaceId: string; propertyId: string }) {
  const filtered = useSiteFiltered(workspaceId, propertyId);
  const d = filtered.data;
  if (!d || d.total === 0) return null;
  const parts = [d.bots && `${d.bots.toLocaleString("en-IN")} bots and crawlers`, d.spam && `${d.spam.toLocaleString("en-IN")} referrer spam`, d.excluded && `${d.excluded.toLocaleString("en-IN")} excluded visitors`].filter(Boolean).join(", ");
  return (
    <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground" title={parts}>
      <ShieldCheck className="size-4" aria-hidden />
      {d.total.toLocaleString("en-IN")} bot visit{d.total === 1 ? "" : "s"} filtered
      <span className="hidden sm:inline">· {parts}</span>
    </p>
  );
}
