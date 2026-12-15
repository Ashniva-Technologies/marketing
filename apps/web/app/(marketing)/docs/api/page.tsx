import { BRAND } from "@ashniva/shared";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "API reference" };

const ENDPOINTS = [
  {
    method: "GET",
    path: "/api/v1/workspaces",
    description: "Lists the workspaces in your organization.",
    example: `{
  "data": [
    { "id": "cmux…", "name": "Acme Retail", "currency": "INR", "timezone": "Asia/Kolkata" }
  ]
}`,
  },
  {
    method: "GET",
    path: "/api/v1/workspaces/{workspaceId}/campaigns?from=2026-10-01&to=2026-10-07",
    description: "Campaigns with totals for the date range. Optional filters: platform (META, GOOGLE, …) and status (ACTIVE, PAUSED).",
    example: `{
  "range": { "from": "2026-10-01", "to": "2026-10-07" },
  "data": [
    {
      "id": "cmux…", "platform": "META", "name": "Festive Sale – Prospecting",
      "status": "ACTIVE", "dailyBudget": 18000, "currency": "INR",
      "metrics": { "spend": 132400.5, "impressions": 802311, "clicks": 11240,
                   "conversions": 322, "conversionValue": 497300, "ctr": 0.014,
                   "cpc": 11.78, "cpa": 411.18, "roas": 3.76 }
    }
  ]
}`,
  },
  {
    method: "GET",
    path: "/api/v1/workspaces/{workspaceId}/metrics?from=2026-10-01&to=2026-10-07",
    description: "Daily totals across all ad accounts in the workspace. Add campaignId to get one campaign.",
    example: `{
  "range": { "from": "2026-10-01", "to": "2026-10-07" },
  "data": [
    { "date": "2026-10-01", "impressions": 312004, "clicks": 3921, "spend": 101233.4,
      "conversions": 268.4, "conversionValue": 401220, "videoViews": 21033 }
  ]
}`,
  },
];

export default function ApiDocsPage() {
  return (
    <article className="mx-auto max-w-3xl px-5 py-14 sm:py-20">
      <header className="mb-10 border-b pb-8 animate-rise">
        <p className="text-sm font-bold text-primary">Developers</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-[-0.02em] sm:text-4xl">{BRAND.name} API</h1>
        <p className="mt-3 text-muted-foreground">
          A read-only REST API for pulling campaigns and performance into BI tools, data warehouses and your own scripts.
          Available on the Agency plan.
        </p>
      </header>

      <section className="space-y-4 animate-rise [--i:1]">
        <h2 className="text-lg font-bold">Authentication</h2>
        <p className="text-[15px] leading-7 text-foreground/85">
          Create a key in <strong>Settings → Developer API</strong> and send it as a bearer token. Keys belong to an
          organization and can read every workspace in it.
        </p>
        <pre className="surface-sunken overflow-x-auto p-4 font-mono text-xs leading-relaxed">
{`curl https://app.ashniva.com/api/v1/workspaces \\
  -H "Authorization: Bearer ak_live_…"`}
        </pre>
        <p className="text-sm text-muted-foreground">
          Rate limit: 120 requests per minute per key. Dates are <code>YYYY-MM-DD</code>; money is in each workspace&apos;s
          currency. Ratios (<code>ctr</code>, <code>conversionRate</code>) are fractions, so 0.014 means 1.4%.
        </p>
      </section>

      <section className="mt-12 space-y-5 animate-rise [--i:2]">
        <h2 className="text-lg font-bold">Endpoints</h2>
        {ENDPOINTS.map((e) => (
          <div key={e.path} className="surface-card space-y-3 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-success-soft px-2.5 py-0.5 font-mono text-xs font-bold text-success">{e.method}</span>
              <code className="min-w-0 font-mono text-sm font-semibold break-all">{e.path}</code>
            </div>
            <p className="text-[15px] text-foreground/85">{e.description}</p>
            <pre className="surface-sunken overflow-x-auto p-4 font-mono text-xs leading-relaxed">{e.example}</pre>
          </div>
        ))}
      </section>

      <section id="send-leads" className="mt-12 scroll-mt-24 space-y-4 animate-rise [--i:3]">
        <h2 className="text-lg font-bold">Send leads in (CRM and websites)</h2>
        <p className="text-[15px] leading-7 text-foreground/85">
          Sending leads uses its own key, not the read key above. Create it in <strong>Integrations → CRM &amp; website leads</strong>. Each key
          belongs to one workspace and can only add and update that workspace&apos;s leads.
        </p>
        <pre className="surface-sunken overflow-x-auto p-4 font-mono text-xs leading-relaxed">
{`curl -X POST https://app.ashniva.com/api/inbound/leads \\
  -H "Authorization: Bearer lk_live_…" \\
  -H "Content-Type: application/json" \\
  -d '{
    "id": "CRM-1001",
    "name": "Asha Verma",
    "phone": "+919800000000",
    "email": "asha@example.com",
    "status": "qualified",
    "source": "website",
    "campaignName": "Diwali offer",
    "fields": { "city": "Pune" }
  }'`}
        </pre>
        <ul className="list-disc space-y-1.5 pl-5 text-[15px] leading-7 text-foreground/85 [overflow-wrap:anywhere]">
          <li>Send at least an <code>id</code>, <code>email</code> or <code>phone</code>.</li>
          <li>Sending the same <code>id</code> again updates that lead. Without an id, the email or phone is used to recognise it.</li>
          <li><code>status</code>: <code>new</code>, <code>contacted</code>, <code>qualified</code>, <code>won</code> or <code>lost</code>.</li>
          <li><code>metaLeadId</code>: for a lead that came from a Meta form, so it is not added twice.</li>
          <li>Several at once: <code>{`{ "leads": [ … ] }`}</code>, up to 100. Form-encoded bodies work too.</li>
          <li>Tools that only accept a URL can use <code>/api/inbound/leads/lk_live_…</code>. Treat that URL like a password.</li>
          <li>A <code>GET</code> on the same address checks the key without adding anything.</li>
          <li>Limit: 300 requests a minute. A request where every lead is rejected returns <code>422</code> with the reasons.</li>
          <li>
            A CRM that already uses its own field names does not need to change: send them as they are, then open <strong>Map fields</strong> on the connection and
            point each of ours (email, phone, status, value…) at the CRM&apos;s field, for example <code>contact.mobile</code>. Their stage words (&ldquo;Hot lead&rdquo;) map to ours. Anything not mapped is kept as a form answer.
          </li>
        </ul>
        <h3 className="pt-2 text-base font-bold">Or let us read the CRM</h3>
        <p className="text-[15px] leading-7 text-foreground/85">
          If the CRM can&apos;t send leads out, use <strong>Read a CRM&apos;s API</strong> in the same place. Give the address that returns its leads as JSON (https only),
          the header and key it expects, and where the list sits in the answer. We read it every 15 minutes or more, ask only for what changed when the CRM
          supports a &ldquo;changed since&rdquo; parameter, and use the same field mapping. A key the CRM refuses pauses the connection until you fix it.
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-[15px] leading-7 text-foreground/85 [overflow-wrap:anywhere]">
          <li>Some CRMs search with a <code>POST</code> body: choose POST and write the JSON, using <code>{`{{since}}`}</code>, <code>{`{{page}}`}</code>, <code>{`{{pageSize}}`}</code> and <code>{`{{cursor}}`}</code>.</li>
          <li>A CRM that wants a login first (OAuth client credentials, or a username and password that return a token): give the login address and body, with <code>{`{{secret}}`}</code> where the secret goes. We log in, take the token from the answer and send it in the header.</li>
          <li>Paging by page number, by a cursor in the answer, or by a ready-made next-page link are all supported.</li>
        </ul>
        <h3 className="pt-2 text-base font-bold">Send changes back to the CRM</h3>
        <p className="text-[15px] leading-7 text-foreground/85">
          Open <strong>Send back</strong> on any connection, read or inbound. Give the address that updates a record (<code>{`{{id}}`}</code> is the CRM&apos;s own id for the lead),
          the method, and the JSON to send, using <code>{`{{status}}`}</code>, <code>{`{{value}}`}</code>, <code>{`{{note}}`}</code>, <code>{`{{name}}`}</code>, <code>{`{{email}}`}</code> and <code>{`{{phone}}`}</code>. Tell us what the CRM calls each stage. When someone here
          changes a lead&apos;s stage, value or note, we update that record a few seconds later and try again if the CRM is busy. Use <strong>Show what would be sent</strong> to see the exact request first.
          The CRM must have an API that updates a record; SOAP and XML-only APIs are not supported.
        </p>
      </section>

      <section className="mt-12 space-y-3 animate-rise [--i:4]">
        <h2 className="text-lg font-bold">Errors</h2>
        <p className="text-[15px] leading-7 text-foreground/85 [overflow-wrap:anywhere]">
          Errors return a JSON body like <code>{`{ "error": { "code": "UNAUTHORIZED", "message": "…" } }`}</code>. Common
          codes: <code>401 UNAUTHORIZED</code> (missing or revoked key), <code>402 FEATURE_LOCKED</code> (plan doesn&apos;t include
          the API), <code>404 NOT_FOUND</code>, <code>422 VALIDATION_ERROR</code> and <code>429 RATE_LIMITED</code>.
        </p>
      </section>
    </article>
  );
}
