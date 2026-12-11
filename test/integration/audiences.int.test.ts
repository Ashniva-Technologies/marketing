/**
 * Ad audiences: lists built from lead stages and site visits, synced to Meta and Google as hashes only,
 * sending just the changes, pausing after repeated failures, behind the same plan and privacy gate as conversions.
 */
import { AUDIENCE_PAUSE_AFTER, AUDIENCE_REMOVAL_TRIES, checkAudienceRequests, checkDataManagerRequests, connectors, VERIFY_DAILY_CAP, googleAudienceHashes, metaAudienceHashes, metaPhoneHash, sha256, syncAudience, syncDueAudiences } from "@ashniva/core";
import { ConnectorError, setDemoRequestStatus, type AdPlatformConnector, type AudienceMember, type DataManagerRequestStatus } from "@ashniva/connectors";
import type { Platform } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser, type OrgOptions } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  setDemoRequestStatus(null);
});

async function setup(opts: { mode?: "DEMO" | "LIVE"; org?: OrgOptions } = {}) {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner, opts.org);
  const meta = await createConnection(org.id, { workspaceId: workspace.id, mode: opts.mode ?? "DEMO" });
  const google = await createConnection(org.id, { workspaceId: workspace.id, mode: opts.mode ?? "DEMO", platform: "GOOGLE" });
  const base = `/api/workspaces/${workspace.id}/audiences`;
  const lead = (status: "NEW" | "QUALIFIED" | "WON" | "LOST", email: string | null, phone: string | null = null) =>
    prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: `crm:${Math.random()}`, status, email, phone, fields: {}, createdTime: new Date() } });
  return { owner, org, workspace, metaAccount: meta.adAccount, googleAccount: google.adAccount, base, lead };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function create(s: Setup, body: Record<string, unknown>) {
  return (await as(s.owner)).post(s.base).send({ privacyAccepted: true, adAccountIds: [s.metaAccount.id], ...body });
}

/** A fake live platform that records what it was sent. */
function livePlatform() {
  const sent = { added: [] as AudienceMember[], removed: [] as AudienceMember[], created: 0 };
  const impl = {
    createCustomerAudience: vi.fn(async () => {
      sent.created++;
      return { id: "6000000000001" };
    }),
    addAudienceMembers: vi.fn(async (_a: unknown, _b: unknown, _id: string, m: AudienceMember[]) => {
      sent.added.push(...m);
      return { received: m.length, response: {} };
    }),
    removeAudienceMembers: vi.fn(async (_a: unknown, _b: unknown, _id: string, m: AudienceMember[]) => {
      sent.removed.push(...m);
      return { received: m.length, response: {} };
    }),
  };
  const real = connectors().get.bind(connectors());
  vi.spyOn(connectors(), "get").mockImplementation((platform: Platform, mode) => (mode === "DEMO" ? real(platform, mode) : ({ platform, ...impl } as unknown as AdPlatformConnector)));
  return { sent, impl };
}

describe("audiences", () => {
  it("creates one audience per picked account, only with the privacy confirmation, and syncs the won leads", async () => {
    const s = await setup();
    await s.lead("WON", "Asha@Example.com", "+91 98765 43210");
    await s.lead("WON", null, "0091 99887 76655");
    await s.lead("QUALIFIED", "q@example.com");
    await s.lead("WON", null, null);

    expect((await create(s, { preset: "won", privacyAccepted: false })).status).toBe(422);
    const res = await create(s, { preset: "won", adAccountIds: [s.metaAccount.id, s.googleAccount.id] });
    expect(res.status).toBe(201);
    expect(res.body.map((a: { platform: string }) => a.platform).sort()).toEqual(["GOOGLE", "META"]);
    expect((await create(s, { preset: "won" })).status).toBe(400);

    for (const a of res.body) expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", added: 2, removed: 0, size: 2 });
    const list = await (await as(s.owner)).get(s.base);
    expect(list.body.available).toBe(true);
    expect(list.body.audiences).toEqual(expect.arrayContaining([expect.objectContaining({ name: "Won customers", size: 2, lastSyncStatus: "SUCCESS", simulated: true, externalId: expect.any(String) })]));

    // Hashes normalised per platform, never the raw details.
    const meta = await prisma.adAudienceMember.findMany({ where: { audience: { platform: "META" } } });
    expect(meta.map((m) => m.phoneHash).sort()).toEqual([sha256("919876543210"), sha256("919988776655")].sort());
    expect(meta.find((m) => m.emailHash)!.emailHash).toBe(sha256("asha@example.com"));
    const google = await prisma.adAudienceMember.findMany({ where: { audience: { platform: "GOOGLE" } } });
    expect(google.map((m) => m.phoneHash).sort()).toEqual([sha256("+919876543210"), sha256("+919988776655")].sort());
    expect(JSON.stringify([meta, google])).not.toMatch(/asha|98765/i);

    const syncs = await (await as(s.owner)).get(`${s.base}/${res.body[0].id}/syncs`);
    expect(syncs.body).toMatchObject([{ status: "SUCCESS", added: 2, size: 2, simulated: true }]);
  });

  it("normalises like each platform asks", () => {
    expect(metaAudienceHashes(" A.B@Gmail.com ", "+91 (98765) 43210")).toEqual({ email: sha256("a.b@gmail.com"), phone: sha256("919876543210") });
    expect(googleAudienceHashes(" A.B@Gmail.com ", "+91 (98765) 43210")).toEqual({ email: sha256("ab@gmail.com"), phone: sha256("+919876543210") });
    expect(googleAudienceHashes("a.b@example.com", "123")).toEqual({ email: sha256("a.b@example.com"), phone: null });
    expect(googleAudienceHashes("A.B+ads@googlemail.com", null).email).toBe(sha256("ab@googlemail.com"));
    expect(googleAudienceHashes("a.b+ads@example.com", null).email).toBe(sha256("a.b+ads@example.com"));
  });

  it("sends only the changes on later syncs", async () => {
    const s = await setup({ mode: "LIVE" });
    const { sent, impl } = livePlatform();
    const asha = await s.lead("WON", "asha@example.com");
    await s.lead("WON", "ravi@example.com");
    const [a] = (await create(s, { preset: "won" })).body;

    expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", added: 2, removed: 0 });
    expect(sent.created).toBe(1);
    expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", added: 0, removed: 0, size: 2 });
    expect(impl.addAudienceMembers).toHaveBeenCalledTimes(1);
    expect(impl.removeAudienceMembers).not.toHaveBeenCalled();

    await prisma.lead.update({ where: { id: asha.id }, data: { status: "LOST" } });
    await s.lead("WON", "neha@example.com");
    expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", added: 1, removed: 1, size: 2 });
    expect(sent.removed).toEqual([{ email: sha256("asha@example.com"), phone: null }]);
    expect(sent.added.at(-1)).toEqual({ email: sha256("neha@example.com"), phone: null });
    expect(sent.created).toBe(1);
    expect((await prisma.adAudience.findUniqueOrThrow({ where: { id: a.id } })).externalId).toBe("6000000000001");
  });

  it("builds a site audience only from identified visitors of the page who never became a lead", async () => {
    const s = await setup();
    const site = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}` } });
    const visit = (visitorId: string, path: string, daysAgo = 1) =>
      prisma.siteEvent.create({ data: { propertyId: site.id, visitorId, sessionId: `s-${visitorId}`, type: "pageview", path, createdAt: new Date(Date.now() - daysAgo * 86_400_000) } });
    const identify = (visitorId: string, email: string) => prisma.siteIdentity.create({ data: { propertyId: site.id, visitorId, emailHash: sha256(email), phoneHash: null } });
    await visit("v-prospect", "/pricing");
    await identify("v-prospect", "prospect@example.com");
    await visit("v-lead", "/pricing/annual");
    await identify("v-lead", "lead@example.com");
    await s.lead("NEW", "Lead@Example.com");
    await visit("v-anon", "/pricing");
    await visit("v-old", "/pricing", 45);
    await identify("v-old", "old@example.com");
    await visit("v-blog", "/blog");
    await identify("v-blog", "blog@example.com");

    const [a] = (await create(s, { preset: "site_pricing", definition: { path: "/pricing", days: 30 } })).body;
    expect(a.name).toBe("Visited /pricing, no lead (last 30 days)");
    expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", size: 1 });
    expect(await prisma.adAudienceMember.findMany({ select: { emailHash: true } })).toEqual([{ emailHash: sha256("prospect@example.com") }]);
  });

  it("adds site visitors known by phone to Meta lists, with the country code Meta matches on", async () => {
    const s = await setup();
    const site = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}` } });
    const visit = (visitorId: string) => prisma.siteEvent.create({ data: { propertyId: site.id, visitorId, sessionId: `s-${visitorId}`, type: "pageview", path: "/pricing", createdAt: new Date(Date.now() - 86_400_000) } });
    // Typed as a local number on the site; the workspace is in India, so Meta's hash has 91 in front.
    expect(metaPhoneHash("98765 43210", "Asia/Kolkata")).toBe(sha256("919876543210"));
    expect(metaPhoneHash("+44 7911 123456", "Asia/Kolkata")).toBe(sha256("447911123456"));
    await visit("v-caller");
    await prisma.siteIdentity.create({ data: { propertyId: site.id, visitorId: "v-caller", emailHash: null, phoneHash: sha256("9876543210"), metaPhoneHash: metaPhoneHash("98765 43210", "Asia/Kolkata") } });
    // Phone hashed the old way only (before the Meta form was kept): nothing Meta could match, so not sent.
    await visit("v-legacy");
    await prisma.siteIdentity.create({ data: { propertyId: site.id, visitorId: "v-legacy", emailHash: null, phoneHash: sha256("9123456780"), metaPhoneHash: null } });

    const [a] = (await create(s, { preset: "site_pricing", definition: { path: "/pricing", days: 30 } })).body;
    expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", size: 1 });
    expect(await prisma.adAudienceMember.findMany({ select: { emailHash: true, phoneHash: true } })).toEqual([{ emailHash: null, phoneHash: sha256("919876543210") }]);
  });

  it("pauses after repeated failures with one alert, at once on a dead login, and resumes on sync now", async () => {
    const s = await setup({ mode: "LIVE" });
    const { impl } = livePlatform();
    impl.addAudienceMembers.mockRejectedValue(new ConnectorError("PLATFORM_ERROR", "Meta is down"));
    await s.lead("WON", "asha@example.com");
    const [a] = (await create(s, { preset: "won" })).body;

    for (let i = 0; i < AUDIENCE_PAUSE_AFTER; i++) expect(await syncAudience(a.id)).toMatchObject({ status: "FAILED", error: "Meta is down" });
    const paused = await prisma.adAudience.findUniqueOrThrow({ where: { id: a.id } });
    expect(paused.pausedAt).not.toBeNull();
    expect(paused).toMatchObject({ lastSyncStatus: "FAILED", size: 0, failuresInRow: AUDIENCE_PAUSE_AFTER });
    expect(await syncAudience(a.id)).toMatchObject({ status: "PAUSED" });
    expect(await syncDueAudiences()).toMatchObject({ checked: 0 });
    expect(await prisma.notification.count({ where: { type: "conversions.audience_paused" } })).toBe(1);
    // The list was created once, even though every upload failed.
    expect(impl.createCustomerAudience).toHaveBeenCalledTimes(1);

    impl.addAudienceMembers.mockRejectedValue(new ConnectorError("AUTH_EXPIRED", "Token expired"));
    const now = await (await as(s.owner)).post(`${s.base}/${a.id}/sync`);
    expect(now.status).toBe(200);
    expect(now.body.outcome).toMatchObject({ status: "FAILED", error: "Token expired" });
    expect(now.body.audience.pausedAt).not.toBeNull();

    impl.addAudienceMembers.mockResolvedValue({ received: 1, response: {} });
    const ok = await (await as(s.owner)).post(`${s.base}/${a.id}/sync`);
    expect(ok.body.outcome).toMatchObject({ status: "SUCCESS", added: 1, size: 1 });
    expect(ok.body.audience).toMatchObject({ pausedAt: null, lastSyncStatus: "SUCCESS" });
  });

  it("syncs what is due every 6 hours, and nothing when off or on a plan without it", async () => {
    const s = await setup();
    await s.lead("WON", "asha@example.com");
    const [a] = (await create(s, { preset: "won" })).body;
    expect(await syncDueAudiences()).toMatchObject({ checked: 1, synced: 1 });
    expect(await syncDueAudiences()).toMatchObject({ checked: 0 });
    await prisma.adAudience.update({ where: { id: a.id }, data: { lastSyncAt: new Date(Date.now() - 7 * 3_600_000) } });
    expect(await syncDueAudiences()).toMatchObject({ checked: 1, synced: 1 });

    expect((await (await as(s.owner)).patch(`${s.base}/${a.id}`).send({ enabled: false })).body).toMatchObject({ enabled: false });
    expect(await syncAudience(a.id)).toMatchObject({ status: "OFF" });

    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "STARTER" } });
    await prisma.adAudience.update({ where: { id: a.id }, data: { enabled: true } });
    expect(await syncAudience(a.id)).toMatchObject({ status: "SKIPPED", error: "Audiences aren't available on the current plan." });
  });

  it("is not part of the Starter plan, and only owners and admins set it up", async () => {
    const starter = await setup({ org: { plan: "STARTER" } });
    expect((await (await as(starter.owner)).get(starter.base)).body.available).toBe(false);
    expect((await create(starter, { preset: "won" })).status).toBe(402);

    const s = await setup();
    const [a] = (await create(s, { preset: "bad" })).body;
    expect(a.name).toBe("Bad leads (exclude)");
    const manager = await createUser();
    const analyst = await createUser();
    await addMember(s.org.id, manager, "MANAGER", [s.workspace.id]);
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(manager)).post(s.base).send({ preset: "won", privacyAccepted: true, adAccountIds: [s.metaAccount.id] })).status).toBe(403);
    expect((await (await as(manager)).post(`${s.base}/${a.id}/sync`)).status).toBe(200);
    expect((await (await as(analyst)).post(`${s.base}/${a.id}/sync`)).status).toBe(403);
    expect((await (await as(analyst)).get(s.base)).status).toBe(200);

    // Another workspace's account can't be used.
    const other = await createConnection(s.org.id, { workspaceId: null });
    expect((await create(s, { preset: "won", adAccountIds: [other.adAccount.id] })).status).toBe(400);
    expect((await (await as(s.owner)).delete(`${s.base}/${a.id}`)).status).toBe(204);
    expect(await prisma.adAudience.count()).toBe(0);
  });

  it("syncs Google lists through the Data Manager API by default, legacy only when picked, with consent only when confirmed", async () => {
    const s = await setup({ mode: "LIVE" });
    const { impl } = livePlatform();
    await s.lead("WON", "asha@example.com");
    const client = await as(s.owner);
    const google = { adAccountIds: [s.googleAccount.id] };
    const optionsOf = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.at(-1)?.[4];

    // A sign-in without the Data Manager scope: the overview says so, and no list is created that could only fail.
    const overview = await client.get(s.base);
    expect(overview.body.googleUploadApi).toBe("DATA_MANAGER");
    expect(overview.body.accounts).toEqual(expect.arrayContaining([expect.objectContaining({ id: s.googleAccount.id, dataManagerReady: false }), expect.objectContaining({ id: s.metaAccount.id, dataManagerReady: true })]));
    const refused = await create(s, { preset: "won", ...google });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toMatch(/Data Manager/);

    // Allowed: consent confirmed at creation goes with the upload.
    const conn = await prisma.adAccount.findUniqueOrThrow({ where: { id: s.googleAccount.id }, select: { connectionId: true } });
    await prisma.platformConnection.update({ where: { id: conn.connectionId }, data: { scopes: ["https://www.googleapis.com/auth/datamanager"] } });
    const [a] = (await create(s, { preset: "won", ...google, consentGranted: true })).body;
    expect(a).toMatchObject({ platform: "GOOGLE", consentGranted: true });
    expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", added: 1 });
    expect(optionsOf(impl.addAudienceMembers)).toEqual({ api: "DATA_MANAGER", consentGranted: true });

    // Withdrawn, and the workspace on the legacy API: no consent claimed, legacy path chosen.
    expect((await client.patch(`${s.base}/${a.id}`).send({ consentGranted: false })).body).toMatchObject({ consentGranted: false, enabled: true });
    await prisma.workspace.update({ where: { id: s.workspace.id }, data: { googleUploadApi: "GOOGLE_ADS" } });
    await prisma.lead.updateMany({ where: { workspaceId: s.workspace.id }, data: { status: "LOST" } });
    expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS", removed: 1 });
    expect(optionsOf(impl.removeAudienceMembers)).toEqual({ api: "GOOGLE_ADS", consentGranted: false });

    // Back on Data Manager with the scope gone: the sync fails without calling Google, and pauses at once.
    await prisma.workspace.update({ where: { id: s.workspace.id }, data: { googleUploadApi: "DATA_MANAGER" } });
    await prisma.platformConnection.update({ where: { id: conn.connectionId }, data: { scopes: [] } });
    await s.lead("WON", "ravi@example.com");
    const calls = impl.addAudienceMembers.mock.calls.length;
    expect(await syncAudience(a.id)).toMatchObject({ status: "FAILED", error: expect.stringMatching(/Allow Data Manager access/) });
    expect(impl.addAudienceMembers.mock.calls.length).toBe(calls);
    expect((await prisma.adAudience.findUniqueOrThrow({ where: { id: a.id } })).pausedAt).not.toBeNull();

    // Consent is a Google confirmation only.
    const [m] = (await create(s, { preset: "qualified" })).body;
    expect((await client.patch(`${s.base}/${m.id}`).send({ consentGranted: true })).status).toBe(400);
    expect(m.consentGranted).toBe(false);
  });

  describe("Data Manager request status", () => {
    const MIN = 60_000;
    /** A sample Google list (Data Manager API) with the latest sync and its log. */
    async function googleList() {
      const s = await setup();
      await s.lead("WON", "asha@example.com");
      await s.lead("WON", "ravi@example.com");
      const created = await create(s, { preset: "won", adAccountIds: [s.googleAccount.id] });
      expect(created.status).toBe(201);
      const [a] = created.body;
      const sync = async () => {
        expect(await syncAudience(a.id)).toMatchObject({ status: "SUCCESS" });
        return prisma.adAudienceSync.findFirstOrThrow({ where: { audienceId: a.id }, orderBy: { startedAt: "desc" } });
      };
      const log = async () => (await (await as(s.owner)).get(`${s.base}/${a.id}/syncs`)).body;
      const audience = () => prisma.adAudience.findUniqueOrThrow({ where: { id: a.id } });
      return { ...s, id: a.id as string, sync, log, audience };
    }
    const after = (row: { finishedAt: Date | null }, ms: number) => new Date(row.finishedAt!.getTime() + ms);
    const answer = (state: DataManagerRequestStatus["state"], rejected = (records: number) => records) =>
      setDemoRequestStatus((_id, records) => ({
        state,
        recordCount: records,
        failedCount: state === "FAILED" || state === "PARTIAL_SUCCESS" ? rejected(records) : 0,
        errors: state === "FAILED" || state === "PARTIAL_SUCCESS" ? [{ reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT", recordCount: rejected(records) }] : [],
        warnings: [],
      }));

    it("checks a sync's requests 30 minutes later and shows what Google confirmed", async () => {
      const g = await googleList();
      const row = await g.sync();
      expect(row).toMatchObject({ added: 2, googleRequestIds: [expect.stringMatching(/^sample-2-/)], googleRequestState: "PENDING" });
      expect((await g.log())[0]).toMatchObject({ status: "SUCCESS", google: { check: "PENDING", confirmed: null, rejected: null } });
      await prisma.adAudience.update({ where: { id: g.id }, data: { failuresInRow: 2 } });

      expect(await checkAudienceRequests(after(row, 10 * MIN))).toMatchObject({ checked: 0 });
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ checked: 1, confirmed: 1 });
      expect((await g.log())[0]).toMatchObject({ status: "SUCCESS", google: { check: "CONFIRMED", confirmed: 2, rejected: 0 } });
      expect((await g.audience()).failuresInRow).toBe(0);
      expect(await checkAudienceRequests(after(row, 2 * 60 * MIN))).toMatchObject({ checked: 0 });
      // A sync with nothing to send has nothing to check.
      expect((await g.sync()).googleRequestState).toBeNull();
    });

    it("counts a sync Google rejected entirely as a failure, pausing after repeats with one alert", async () => {
      const g = await googleList();
      answer("FAILED");
      for (let i = 0; i < AUDIENCE_PAUSE_AFTER; i++) {
        if (i) await g.lead("WON", `new${i}@example.com`);
        const row = await g.sync();
        // Two workers at once: each request is checked once.
        const runs = await Promise.all([checkAudienceRequests(after(row, 31 * MIN)), checkAudienceRequests(after(row, 31 * MIN))]);
        expect(runs[0].checked + runs[1].checked).toBe(1);
        expect((await g.audience()).failuresInRow).toBe(i + 1);
      }
      const audience = await g.audience();
      expect(audience.pausedAt).not.toBeNull();
      expect(audience.pauseReason).toBe("Google rejected 1 of 1: invalid format");
      expect(await prisma.notification.count({ where: { type: "conversions.audience_paused" } })).toBe(1);
      expect((await g.log()).at(-1)).toMatchObject({ status: "SUCCESS", error: "Google rejected 2 of 2: invalid format", google: { check: "REJECTED", confirmed: 0, rejected: 2 } });
    });

    it("records a partial success in the log without counting it as a failed sync; a count without indices starts a search", async () => {
      const g = await googleList();
      answer("PARTIAL_SUCCESS", () => 1);
      const row = await g.sync();
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ rejected: 1 });
      const error = "Google rejected 1 of 2: invalid format. Finding which of 2 Google rejected…";
      expect((await g.log())[0]).toMatchObject({ error, google: { check: "REJECTED", confirmed: 1, rejected: 1, message: error } });
      expect(await g.audience()).toMatchObject({ failuresInRow: 0, pausedAt: null, size: 2 });
      expect(await prisma.adAudienceMember.count({ where: { audienceId: g.id, rejectedAt: { not: null } } })).toBe(0);
    });

    const googleKey = (email: string) => `${googleAudienceHashes(email, null).email}|`;
    const demoGoogle = () => connectors().get("GOOGLE", "DEMO");
    const setEmail = (g: { workspace: { id: string } }, from: string, data: { email?: string; status?: "LOST" | "WON" }) => prisma.lead.updateMany({ where: { workspaceId: g.workspace.id, email: from }, data });

    it("maps Google's recordIndices to the members sent, leaves them out, and sends them again only when their details change", async () => {
      const g = await googleList();
      await g.lead("WON", "bad@example.com");
      const row = await g.sync();
      const request = await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: row.id } });
      expect(request).toMatchObject({ op: "ADD", state: "PENDING", requestId: row.googleRequestIds[0] });
      expect([...request.memberKeys].sort()).toEqual([googleKey("asha@example.com"), googleKey("bad@example.com"), googleKey("ravi@example.com")].sort());
      const index = request.memberKeys.indexOf(googleKey("bad@example.com"));
      setDemoRequestStatus(() => ({
        state: "PARTIAL_SUCCESS",
        recordCount: 3,
        failedCount: 1,
        errors: [{ reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT", recordCount: 1 }],
        warnings: [],
        rejectedRecords: [{ index, reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT" }],
      }));
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ checked: 1, rejected: 1 });

      const members = await prisma.adAudienceMember.findMany({ where: { audienceId: g.id } });
      expect(members.filter((m) => m.rejectedAt).map((m) => [m.key, m.rejectReason])).toEqual([[googleKey("bad@example.com"), "invalid format"]]);
      expect((await g.audience()).size).toBe(2);
      expect((await (await as(g.owner)).get(g.base)).body.audiences[0]).toMatchObject({ size: 2, rejected: 1, rejectReason: "invalid format" });
      expect((await g.log())[0]).toMatchObject({ error: "Google rejected 1 of 3: invalid format", google: { check: "REJECTED", confirmed: 2, rejected: 1 } });

      // Not sent again while the details are the same: a bad hash doesn't loop.
      setDemoRequestStatus(null);
      const add = vi.spyOn(demoGoogle(), "addAudienceMembers");
      const remove = vi.spyOn(demoGoogle(), "removeAudienceMembers");
      expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", added: 0, removed: 0, size: 2 });
      expect(add).not.toHaveBeenCalled();

      // Fixed details: a new key, sent; the rejected one is forgotten without a removal (Google never had it).
      await setEmail(g, "bad@example.com", { email: "fixed@example.com" });
      expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", added: 1, removed: 0, size: 3 });
      expect(add.mock.calls[0]![3]).toEqual([googleAudienceHashes("fixed@example.com", null)]);
      expect(remove).not.toHaveBeenCalled();
      expect(await prisma.adAudienceMember.count({ where: { audienceId: g.id, rejectedAt: { not: null } } })).toBe(0);
    });

    it("checks the requests Google accepted before a sync failed, and shows Google's answer in that sync's log", async () => {
      const g = await googleList();
      await g.sync();
      await g.lead("WON", "new@example.com");
      await setEmail(g, "asha@example.com", { status: "LOST" });
      vi.spyOn(demoGoogle(), "removeAudienceMembers").mockRejectedValueOnce(new ConnectorError("PLATFORM_ERROR", "Google is down"));
      expect(await syncAudience(g.id)).toMatchObject({ status: "FAILED", added: 1, removed: 0 });
      const failed = await prisma.adAudienceSync.findFirstOrThrow({ where: { audienceId: g.id, status: "FAILED" } });
      expect(failed).toMatchObject({ googleRequestIds: [expect.stringMatching(/^sample-1-/)], googleRequestState: "PENDING" });
      expect(await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: failed.id } })).toMatchObject({ op: "ADD", memberKeys: [googleKey("new@example.com")] });

      // The first sync's request and the failed sync's: both checked.
      expect(await checkAudienceRequests(after(failed, 31 * MIN))).toMatchObject({ checked: 2, confirmed: 2 });
      expect((await g.log())[0]).toMatchObject({ status: "FAILED", error: "Google is down", google: { check: "CONFIRMED", confirmed: 1, rejected: 0 } });
      // A failed sync stays a failure: Google confirming what it took doesn't clear the count.
      expect((await g.audience()).failuresInRow).toBe(1);
      // The removal that failed is sent next time.
      expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", added: 0, removed: 1, size: 2 });
    });

    it("puts back a member whose removal Google rejected, so the next sync removes it again", async () => {
      const g = await googleList();
      expect(await checkAudienceRequests(after(await g.sync(), 31 * MIN))).toMatchObject({ confirmed: 1 });
      await setEmail(g, "asha@example.com", { status: "LOST" });
      const row = await g.sync();
      expect(row).toMatchObject({ removed: 1, size: 1 });
      expect(await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: row.id } })).toMatchObject({ op: "REMOVE", memberKeys: [googleKey("asha@example.com")] });

      answer("FAILED");
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ checked: 1, rejected: 1 });
      expect(await g.audience()).toMatchObject({ size: 2 });
      expect(await prisma.adAudienceMember.findUnique({ where: { audienceId_key: { audienceId: g.id, key: googleKey("asha@example.com") } } })).toMatchObject({ rejectedAt: null });

      setDemoRequestStatus(null);
      const remove = vi.spyOn(demoGoogle(), "removeAudienceMembers");
      expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", added: 0, removed: 1 });
      expect(remove.mock.calls[0]![3]).toEqual([googleAudienceHashes("asha@example.com", null)]);
    });

    it("gives up on a removal Google rejects 3 times, keeps it apart, and starts again if the person comes back", async () => {
      const g = await googleList();
      expect(await checkAudienceRequests(after(await g.sync(), 31 * MIN))).toMatchObject({ confirmed: 1 });
      await setEmail(g, "asha@example.com", { status: "LOST" });
      const asha = () => prisma.adAudienceMember.findUniqueOrThrow({ where: { audienceId_key: { audienceId: g.id, key: googleKey("asha@example.com") } } });
      const reject = () =>
        setDemoRequestStatus((_id, records) => ({
          state: "PARTIAL_SUCCESS",
          recordCount: records,
          failedCount: 1,
          errors: [{ reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT", recordCount: 1 }],
          warnings: [],
          rejectedRecords: [{ index: 0, reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT" }],
        }));
      for (let i = 1; i <= AUDIENCE_REMOVAL_TRIES; i++) {
        setDemoRequestStatus(null);
        const row = await g.sync();
        expect(row.removed).toBe(1);
        reject();
        expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ checked: 1, rejected: 1 });
        expect(await asha()).toMatchObject({ removalRejections: i, rejectedAt: i < AUDIENCE_REMOVAL_TRIES ? null : expect.any(Date) });
      }
      expect(await asha()).toMatchObject({ rejectReason: "removal given up: invalid format" });
      expect((await g.log())[0]).toMatchObject({ google: { check: "REJECTED", message: "Google rejected 1 of 1: invalid format; 1 removal given up after 3 rejections" } });
      expect(await g.audience()).toMatchObject({ size: 1, pausedAt: null });

      // Not sent again, kept (not forgotten), out of the size, and shown apart.
      setDemoRequestStatus(null);
      const remove = vi.spyOn(demoGoogle(), "removeAudienceMembers");
      expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", added: 0, removed: 0, size: 1 });
      expect(remove).not.toHaveBeenCalled();
      expect((await (await as(g.owner)).get(g.base)).body.audiences[0]).toMatchObject({ size: 1, rejected: 1, removalGivenUp: 1, rejectReason: "removal given up: invalid format" });

      // Back in the list: on Google's list all along, so they count again, with the counter reset.
      await setEmail(g, "asha@example.com", { status: "WON" });
      expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", added: 0, removed: 0, size: 2 });
      expect(await asha()).toMatchObject({ rejectedAt: null, rejectReason: null, removalRejections: 0 });
    });

    it("gives up at once on a request id Google doesn't know (NOT_FOUND), as unconfirmed", async () => {
      const g = await googleList();
      answer("NOT_FOUND");
      const row = await g.sync();
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ checked: 1, expired: 1 });
      expect(await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: row.id } })).toMatchObject({ state: "EXPIRED", nextAt: null, error: expect.stringContaining("doesn't know") });
      expect((await g.log())[0]).toMatchObject({ status: "SUCCESS", error: null, google: { check: "UNCONFIRMED", confirmed: null, rejected: null } });
      expect(await g.audience()).toMatchObject({ failuresInRow: 0, pausedAt: null, size: 2 });
      expect(await checkAudienceRequests(after(row, 3 * 60 * MIN))).toMatchObject({ checked: 0 });
    });

    it("checks again later while Google is processing, and gives up after 24 hours", async () => {
      const g = await googleList();
      answer("PROCESSING");
      const row = await g.sync();
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ processing: 1 });
      expect((await prisma.adAudienceSync.findUniqueOrThrow({ where: { id: row.id } })).googleRequestState).toBe("PROCESSING");
      const waiting = await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: row.id } });
      expect(waiting.state).toBe("PROCESSING");
      expect(waiting.nextAt!.getTime()).toBeGreaterThan(after(row, 70 * MIN).getTime());
      expect((await g.log())[0]).toMatchObject({ google: { check: "PENDING" } });

      expect(await checkAudienceRequests(after(row, 25 * 60 * MIN))).toMatchObject({ expired: 1 });
      expect((await g.log())[0]).toMatchObject({ google: { check: "UNCONFIRMED", confirmed: null, rejected: null } });
      expect(await g.audience()).toMatchObject({ failuresInRow: 0, pausedAt: null });
    });

    describe("finding which members Google rejected when it gave a count only", () => {
      const countOnly = (records: number, rejected: number, extra: Partial<DataManagerRequestStatus> = {}): DataManagerRequestStatus => ({
        state: rejected ? (rejected >= records ? "FAILED" : "PARTIAL_SUCCESS") : "SUCCESS",
        recordCount: records,
        failedCount: rejected,
        errors: rejected ? [{ reason: "PROCESSING_ERROR_REASON_INVALID_FORMAT", recordCount: rejected }] : [],
        warnings: [],
        ...extra,
      });
      /** Google's answers: a count only, for every request carrying the bad member (old uploads: always). */
      const rejectsOnly = (bad: string) =>
        setDemoRequestStatus(async (requestId, records) => {
          const row = await prisma.adAudienceRequest.findFirstOrThrow({ where: { requestId } });
          return countOnly(records, row.op === "UNKNOWN" || row.memberKeys.includes(bad) ? 1 : 0);
        });
      const verifies = (where: Record<string, unknown> = {}) => prisma.adAudienceRequest.findMany({ where: { op: "VERIFY", ...where }, orderBy: [{ depth: "asc" }, { sentAt: "asc" }] });
      const rejectedMembers = (id: string) => prisma.adAudienceMember.findMany({ where: { audienceId: id, rejectedAt: { not: null } }, select: { key: true, rejectReason: true } });
      /** A Google list of 8 (asha, ravi and six more). */
      async function eight() {
        const g = await googleList();
        for (let i = 1; i <= 6; i++) await g.lead("WON", `p${i}@example.com`);
        return g;
      }
      const ticks = async (from: Date, n: number, step = 31 * MIN) => {
        for (let i = 1; i <= n; i++) await checkDataManagerRequests(new Date(from.getTime() + i * step));
      };

      it("pinpoints the 1 of 8 Google rejected by sending halves again, clearing the halves with no rejections", async () => {
        const g = await eight();
        const bad = googleKey("p4@example.com");
        rejectsOnly(bad);
        const row = await g.sync();
        expect(row.added).toBe(8);

        // First check: the count only, so the search starts and the first halves go out.
        const first = await checkDataManagerRequests(after(row, 31 * MIN));
        expect(first.audiences).toMatchObject({ checked: 1, rejected: 1 });
        expect(first.verifications).toMatchObject({ audiences: 1, sent: 2 });
        expect((await g.log())[0]).toMatchObject({ error: "Google rejected 1 of 8: invalid format. Finding which of 8 Google rejected…", google: { check: "REJECTED", rejected: 1 } });
        const root = await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: row.id, op: "ADD" } });
        const halves = await verifies();
        expect(halves.map((h) => h.memberKeys.length)).toEqual([4, 4]);
        expect([...halves[0]!.memberKeys, ...halves[1]!.memberKeys].sort()).toEqual([...root.memberKeys].sort());
        expect(halves.every((h) => h.parentId === root.id && h.rootId === root.id && h.depth === 1 && h.syncId === row.id)).toBe(true);
        expect((await g.audience()).lastSyncStatus).toBe("SUCCESS");

        await ticks(after(row, 31 * MIN), 3);
        expect(await rejectedMembers(g.id)).toEqual([{ key: bad, rejectReason: "invalid format" }]);
        const all = await verifies();
        // 2 halves, 2 quarters, 2 single members; each half without the bad member is cleared, not split.
        expect(all.map((v) => v.depth)).toEqual([1, 1, 2, 2, 3, 3]);
        expect(all.filter((v) => v.search === "CLEAR")).toHaveLength(3);
        expect(all.filter((v) => v.search === "FOUND")).toEqual([expect.objectContaining({ memberKeys: [bad], found: 1 })]);
        expect(await prisma.adAudienceRequest.findUniqueOrThrow({ where: { id: root.id } })).toMatchObject({ search: "DONE", found: 1 });
        expect(await g.audience()).toMatchObject({ size: 7, failuresInRow: 0, lastSyncStatus: "SUCCESS" });
        expect((await g.log())[0]).toMatchObject({ error: "Google rejected 1 of 8: invalid format. Found the one Google rejected by sending again; left out of the list" });
        // Nothing more is sent, and the next sync doesn't send the rejected member again.
        await ticks(after(row, 5 * 60 * MIN), 2);
        expect(await verifies()).toHaveLength(6);
        expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", added: 0, removed: 0, size: 7 });
      });

      it("keeps to the daily cap of checks per audience, and goes on the next day", async () => {
        const g = await eight();
        for (let i = 7; i <= 14; i++) await g.lead("WON", `p${i}@example.com`);
        // Every request reports one rejection: the search can only end at single members.
        setDemoRequestStatus((_id, records) => countOnly(records, 1));
        const row = await g.sync();
        expect(row.added).toBe(16);
        await ticks(after(row, 0), 8);
        expect(await verifies()).toHaveLength(VERIFY_DAILY_CAP);
        expect((await g.log())[0].error).toBe("Google rejected 1 of 16: invalid format. Finding which of 16 Google rejected…");
        // A day after the first checks went out, the rest are sent.
        await ticks(after(row, 26 * 60 * MIN), 3);
        expect((await verifies()).length).toBeGreaterThan(VERIFY_DAILY_CAP);
        expect((await verifies()).length).toBeLessThanOrEqual(2 + 4 + 8 + 16);
      });

      it("stops at the most halvings, and when a check comes back without counts", async () => {
        const g = await eight();
        const bad = googleKey("asha@example.com");
        rejectsOnly(bad);
        const row = await g.sync();
        await checkDataManagerRequests(after(row, 31 * MIN));
        // As if the halves were already as deep as a list of 8 may go (log2(8) + 1).
        await prisma.adAudienceRequest.updateMany({ where: { op: "VERIFY" }, data: { depth: 4 } });
        await ticks(after(row, 31 * MIN), 3);
        expect(await verifies()).toHaveLength(2);
        expect((await verifies()).map((v) => v.search).sort()).toEqual(["CLEAR", "STOPPED"]);
        expect(await rejectedMembers(g.id)).toEqual([]);
        expect((await g.log())[0].error).toBe("Google rejected 1 of 8: invalid format. Found 0 of the 1 Google rejected, then stopped: reached 4 halvings");
        expect(await g.audience()).toMatchObject({ size: 8 });

        // A check answered without counts: nothing is guessed, the search stops.
        await g.lead("WON", "q1@example.com");
        await g.lead("WON", "q2@example.com");
        const next = await g.sync();
        setDemoRequestStatus(async (requestId, records) => {
          const r = await prisma.adAudienceRequest.findFirstOrThrow({ where: { requestId } });
          return r.op === "VERIFY" ? countOnly(records, 0, { recordCount: null }) : countOnly(records, 1);
        });
        await ticks(after(next, 0), 4);
        const root = await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: next.id, op: "ADD" } });
        expect(root).toMatchObject({ search: "STOPPED", searchNote: "Google gave no counts for a check" });
        expect(await verifies({ rootId: root.id })).toHaveLength(2);
      });

      it("waits while the audience is paused or another sync holds it", async () => {
        const g = await eight();
        rejectsOnly(googleKey("ravi@example.com"));
        const row = await g.sync();
        expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ rejected: 1 });

        await prisma.adAudience.update({ where: { id: g.id }, data: { pausedAt: new Date(), pauseReason: "test" } });
        expect((await checkDataManagerRequests(after(row, 32 * MIN))).verifications).toMatchObject({ sent: 0, skipped: 1 });
        await prisma.adAudience.update({ where: { id: g.id }, data: { pausedAt: null, lastSyncStatus: "RUNNING" } });
        expect((await checkDataManagerRequests(after(row, 33 * MIN))).verifications).toMatchObject({ sent: 0, skipped: 1 });
        expect(await verifies()).toHaveLength(0);

        await prisma.adAudience.update({ where: { id: g.id }, data: { lastSyncStatus: "SUCCESS" } });
        expect((await checkDataManagerRequests(after(row, 34 * MIN))).verifications).toMatchObject({ sent: 2 });
        // The claim is given back as it was found.
        expect((await g.audience()).lastSyncStatus).toBe("SUCCESS");
      });

      it("tries a removal Google rejected with a count only again whole, under the 3-try cap", async () => {
        const g = await googleList();
        expect(await checkAudienceRequests(after(await g.sync(), 31 * MIN))).toMatchObject({ confirmed: 1 });
        await setEmail(g, "asha@example.com", { status: "LOST" });
        await setEmail(g, "ravi@example.com", { status: "LOST" });
        for (let i = 1; i <= AUDIENCE_REMOVAL_TRIES; i++) {
          setDemoRequestStatus(null);
          const row = await g.sync();
          expect(row).toMatchObject({ removed: 2, size: 0 });
          setDemoRequestStatus((_id, records) => countOnly(records, 1));
          expect((await checkDataManagerRequests(after(row, 31 * MIN))).verifications).toMatchObject({ sent: 0 });
          const members = await prisma.adAudienceMember.findMany({ where: { audienceId: g.id } });
          expect(members.map((m) => m.removalRejections)).toEqual([i, i]);
          expect(members.every((m) => (i < AUDIENCE_REMOVAL_TRIES ? m.rejectedAt === null : m.rejectReason === "removal given up: invalid format"))).toBe(true);
        }
        expect((await g.log())[0].error).toBe("Google rejected 1 of 2: invalid format (Google gave the count only, so all 2 removals are sent again); 2 removals given up after 3 rejections");
        expect(await verifies()).toHaveLength(0);
        setDemoRequestStatus(null);
        expect(await syncAudience(g.id)).toMatchObject({ status: "SUCCESS", removed: 0, size: 0 });
      });

      it("rebuilds an older upload's members from its sync's time and pinpoints the rejected one", async () => {
        const g = await googleList();
        expect(await checkAudienceRequests(after(await g.sync(), 31 * MIN))).toMatchObject({ confirmed: 1 });
        for (let i = 1; i <= 6; i++) await g.lead("WON", `p${i}@example.com`);
        const row = await g.sync();
        expect(row.added).toBe(6);
        // As carried over by the migration: which members it sent wasn't kept.
        await prisma.adAudienceRequest.updateMany({ where: { syncId: row.id }, data: { op: "UNKNOWN", memberKeys: [] } });
        const bad = googleKey("p2@example.com");
        rejectsOnly(bad);

        await checkDataManagerRequests(after(row, 31 * MIN));
        const root = await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: row.id, op: "UNKNOWN" } });
        // Only the six that sync added, not the two from before.
        expect([...root.memberKeys].sort()).toEqual([1, 2, 3, 4, 5, 6].map((i) => googleKey(`p${i}@example.com`)).sort());
        expect((await g.log())[0].error).toBe("Google rejected 1 of 6: invalid format. Finding which of 6 Google rejected…");
        await ticks(after(row, 31 * MIN), 4);
        expect(await rejectedMembers(g.id)).toEqual([{ key: bad, rejectReason: "invalid format" }]);
        expect(await prisma.adAudienceRequest.findUniqueOrThrow({ where: { id: root.id } })).toMatchObject({ search: "DONE", found: 1 });
        expect((await g.log())[0].error).toBe("Google rejected 1 of 6: invalid format. Found the one Google rejected by sending again; left out of the list");
        expect(await g.audience()).toMatchObject({ size: 7 });
      });

      it("says once that an older upload can't be attributed when its sync's members can't be told apart", async () => {
        const g = await eight();
        const row = await g.sync();
        // Two requests in one old sync: which members each carried can't be told.
        await prisma.adAudienceRequest.updateMany({ where: { syncId: row.id }, data: { op: "UNKNOWN", memberKeys: [] } });
        await prisma.adAudienceRequest.create({ data: { syncId: row.id, requestId: "sample-0-old", op: "UNKNOWN", memberKeys: [], priorRejections: [], simulated: true, sentAt: row.finishedAt!, nextAt: row.finishedAt! } });
        setDemoRequestStatus((_id, records) => countOnly(records, records ? 1 : 0));
        await ticks(after(row, 0), 3);
        expect(await verifies()).toHaveLength(0);
        const request = await prisma.adAudienceRequest.findFirstOrThrow({ where: { syncId: row.id, rejected: 1 } });
        expect(request).toMatchObject({ search: "CANNOT_ATTRIBUTE", searchNote: "that sync sent 2 requests, and which members each carried wasn't kept" });
        const error = (await g.log())[0].error as string;
        expect(error).toBe("Google rejected 1 of 8: invalid format. Cannot attribute: that sync sent 2 requests, and which members each carried wasn't kept");
        expect(error.match(/Cannot attribute/g)).toHaveLength(1);
        expect(await rejectedMembers(g.id)).toEqual([]);
      });
    });
  });
});
