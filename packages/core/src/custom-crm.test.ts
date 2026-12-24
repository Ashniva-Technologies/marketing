import type { PullConfig } from "@ashniva/shared";
import { afterEach, describe, expect, it } from "vitest";
import { buildPullUrl, customCrmDeps, CustomCrmError, listFrom, previewWrite, render, renderWrite, resolvePublic, testPull } from "./custom-crm";
import { previewLead, readLead, valueAtPath } from "./lead-intake";

const cfg = (over: Partial<PullConfig> = {}): PullConfig => ({
  url: "https://crm.example.com/api/leads",
  listPath: "data.items",
  sinceFormat: "iso",
  pageSize: 100,
  firstPage: 1,
  everyMinutes: 30,
  method: "GET",
  tokenFormat: "form",
  tokenPath: "access_token",
  authPrefix: "Bearer ",
  ...over,
});

describe("field mapping", () => {
  const sample = { lead_id: 77, contact: { mobile: "98765 43210", mail: "A@X.com" }, stage: "Hot", budget: "₹25,000", cf_city: "Jaipur" };

  it("reads values by dotted path and keeps the rest as answers", () => {
    const l = readLead(sample, { fields: { id: "lead_id", phone: "contact.mobile", email: "contact.mail", status: "stage", value: "budget" }, statusMap: { hot: "QUALIFIED" } });
    expect(l.reference).toBe("77");
    expect(l.phone).toBe("98765 43210");
    expect(l.email).toBe("A@X.com");
    expect(l.status).toBe("QUALIFIED");
    expect(l.value).toBe(25000);
    expect(l.fields).toEqual({ cf_city: ["Jaipur"] });
  });

  it("matches their stage words without case and does not lose a lead over an unmapped stage", () => {
    const map = { fields: { status: "stage", id: "lead_id" }, statusMap: { hot: "QUALIFIED" } } as const;
    expect(readLead({ lead_id: 1, stage: "HOT" }, map).status).toBe("QUALIFIED");
    expect(readLead({ lead_id: 1, stage: "Dormant" }, map).status).toBeNull();
  });

  it("still refuses an unknown status when nothing is mapped", () => {
    expect(() => readLead({ id: 1, status: "Dormant" })).toThrow(/Unknown status/);
  });

  it("finds keys that contain a dot and walks arrays", () => {
    expect(valueAtPath({ "a.b": 1 }, "a.b")).toBe(1);
    expect(valueAtPath({ phones: ["1", "2"] }, "phones.1")).toBe("2");
    expect(valueAtPath({ a: null }, "a.b")).toBeUndefined();
  });

  it("previews without storing and explains a refusal", () => {
    expect(previewLead(sample, { fields: { id: "lead_id" }, statusMap: {} }).read?.reference).toBe("77");
    const bad = previewLead({ nothing: "here" }, null);
    expect(bad.ok).toBe(false);
    expect(bad.message).toMatch(/at least an id, email or phone/);
  });
});

describe("reading a CRM's API", () => {
  afterEach(() => {
    customCrmDeps.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  });

  it("builds the address with the since, page and size parameters", () => {
    const url = buildPullUrl(cfg({ sinceParam: "updated_since", sinceFormat: "unix", pageParam: "page", pageSizeParam: "limit" }), new Date("2026-12-01T00:00:00Z"), 2);
    expect(url.searchParams.get("updated_since")).toBe("1796083200");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("limit")).toBe("100");
  });

  it("finds the list, or says where it might be", () => {
    expect(listFrom({ data: { items: [1, 2] } }, "data.items")).toEqual([1, 2]);
    expect(listFrom([1], "")).toEqual([1]);
    expect(() => listFrom({ results: [1] }, "")).toThrow(/"results"/);
    expect(() => listFrom({ data: {} }, "data.items")).toThrow(/data\.items/);
  });

  it("refuses private, local and plain-http addresses", async () => {
    await expect(resolvePublic(new URL("http://crm.example.com"))).rejects.toThrow(/https/);
    await expect(resolvePublic(new URL("https://localhost/x"))).rejects.toThrow(/private/);
    await expect(resolvePublic(new URL("https://10.0.0.5/x"))).rejects.toThrow(/private/);
    await expect(resolvePublic(new URL("https://[::1]/x"))).rejects.toThrow(/private/);
    await expect(resolvePublic(new URL("https://user:pw@crm.example.com/"))).rejects.toThrow(/username/);
    customCrmDeps.lookup = async () => [{ address: "169.254.169.254", family: 4 }];
    await expect(resolvePublic(new URL("https://sneaky.example.com/"))).rejects.toThrow(/private/);
  });

  it("tests a CRM: shows the first lead and how it would be read, and turns errors into messages", async () => {
    customCrmDeps.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    let reply = { status: 200, body: JSON.stringify({ data: { items: [{ lead_id: 5, contact: { mail: "b@x.com" }, stage: "Won" }] } }) };
    customCrmDeps.request = async () => reply;
    const ok = await testPull(cfg(), "Bearer k", { fields: { id: "lead_id", email: "contact.mail", status: "stage" }, statusMap: { won: "WON" } });
    expect(ok.ok).toBe(true);
    expect(ok.found).toBe(1);
    expect(ok.preview?.read).toMatchObject({ reference: "5", email: "b@x.com", status: "WON" });

    reply = { status: 401, body: "" };
    expect((await testPull(cfg(), "bad", null)).message).toMatch(/refused the key/);
    reply = { status: 200, body: "<html>" };
    expect((await testPull(cfg(), null, null)).message).toMatch(/isn't JSON/);
    reply = { status: 302, body: "" };
    expect((await testPull(cfg(), null, null)).message).toMatch(/redirected/);
    expect(CustomCrmError).toBeDefined();
  });

  it("fills templates: text is escaped inside quotes, numbers stay numbers, a missing value is null", () => {
    expect(render('{"s":"{{status}}","v":{{value}},"n":"{{note}}"}', { status: 'Hot "lead"', value: 25000, note: "a\nb" })).toBe('{"s":"Hot \\"lead\\"","v":25000,"n":"a\\nb"}');
    expect(render('{"v":{{value}}}', { value: null })).toBe('{"v":null}');
    expect(render("https://x.com/l/{{id}}?a={{id}}", { id: "A/B 1" }, "url")).toBe("https://x.com/l/A%2FB%201?a=A%2FB%201");
    expect(render("grant_type=client_credentials&client_secret={{secret}}", { secret: "p&w=" }, "form")).toBe("grant_type=client_credentials&client_secret=p%26w%3D");
  });

  it("POSTs a body with since, page and cursor, after logging in for a token", async () => {
    customCrmDeps.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const seen: { method: string; url: string; headers: Record<string, string>; body: string | null }[] = [];
    customCrmDeps.request = async (url, _t, method, headers, body) => {
      seen.push({ method, url: url.toString(), headers, body });
      if (url.pathname === "/oauth/token") return { status: 200, body: JSON.stringify({ access_token: "tok123" }) };
      return { status: 200, body: JSON.stringify({ rows: [{ id: 1, email: "a@x.com" }], next: "c2" }) };
    };
    const r = await testPull(
      cfg({
        url: "https://crm.example.com/search",
        listPath: "rows",
        method: "POST",
        bodyTemplate: '{"page":{{page}},"limit":{{pageSize}},"after":"{{cursor}}"}',
        authHeader: "Authorization",
        tokenUrl: "https://crm.example.com/oauth/token",
        tokenBody: "grant_type=client_credentials&client_id=abc&client_secret={{secret}}",
      }),
      "s3cret",
      null,
    );
    expect(r.ok).toBe(true);
    expect(seen[0]).toMatchObject({ method: "POST", url: "https://crm.example.com/oauth/token", body: "grant_type=client_credentials&client_id=abc&client_secret=s3cret" });
    expect(seen[0]!.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(seen[1]).toMatchObject({ method: "POST", url: "https://crm.example.com/search", body: '{"page":1,"limit":100,"after":""}' });
    expect(seen[1]!.headers.Authorization).toBe("Bearer tok123");
  });

  it("explains a login that gives no token and a body that isn't JSON", async () => {
    customCrmDeps.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    customCrmDeps.request = async () => ({ status: 200, body: JSON.stringify({ nope: true }) });
    const noToken = await testPull(cfg({ authHeader: "Authorization", tokenUrl: "https://crm.example.com/t", tokenBody: "x={{secret}}" }), "s", null);
    expect(noToken.message).toMatch(/no token at "access_token"/);
    customCrmDeps.request = async () => ({ status: 200, body: "{}" });
    const bad = await testPull(cfg({ method: "POST", bodyTemplate: '{"since": {{since}}}' }), null, null);
    expect(bad.message).toMatch(/isn't valid JSON/);
  });

  it("works out what to send back to the CRM, in the CRM's own words", () => {
    const wc = { url: "https://crm.example.com/leads/{{id}}", method: "PATCH" as const, bodyTemplate: '{"stage":"{{status}}","amount":{{value}}}', statusOut: { QUALIFIED: "Hot lead" }, sameAuth: true, tokenFormat: "form" as const, tokenPath: "access_token", authPrefix: "Bearer " };
    const lead = { name: "A", email: null, phone: null, status: "QUALIFIED" as const, note: null, crmId: "CRM 7", value: "40000.00" };
    expect(renderWrite(wc, lead)).toEqual({ method: "PATCH", url: "https://crm.example.com/leads/CRM%207", body: '{"stage":"Hot lead","amount":40000}' });
    expect(renderWrite(wc, { ...lead, status: "WON", value: null }).body).toBe('{"stage":"Won","amount":null}');
    expect(previewWrite(wc, lead).ok).toBe(true);
    expect(previewWrite({ ...wc, bodyTemplate: '{"stage": {{status}}}' }, lead)).toMatchObject({ ok: false });
  });
});

describe("statusWord (write-back words)", () => {
  it("prefers the operation status, then the sales status, then the stage", async () => {
    const { statusWord } = await import("./custom-crm");
    const cfg = { statusOut: { "ops:PROFILE_SHARED": "Shared", "sales:NOT_REACHABLE": "No answer", QUALIFIED: "Hot" } };
    expect(statusWord(cfg, { status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED" })).toBe("Shared");
    expect(statusWord(cfg, { status: "CONTACTED", salesStatus: "NOT_REACHABLE" })).toBe("No answer");
    expect(statusWord(cfg, { status: "QUALIFIED" })).toBe("Hot");
    expect(statusWord({ statusOut: {} }, { status: "QUALIFIED", opsStatus: "PROFILE_SHARED" }, true)).toBe("Profile Shared");
    expect(statusWord({ statusOut: {} }, { status: "QUALIFIED" })).not.toBe("");
  });
});
