/**
 * Ad audiences: lists built from lead stages and site visits, synced to Meta and Google as hashes only,
 * sending just the changes, pausing after repeated failures, behind the same plan and privacy gate as conversions.
 */
import { AUDIENCE_PAUSE_AFTER, checkAudienceRequests, connectors, googleAudienceHashes, metaAudienceHashes, metaPhoneHash, sha256, syncAudience, syncDueAudiences } from "@ashniva/core";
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

    it("records a partial success in the log without counting it as a failed sync", async () => {
      const g = await googleList();
      answer("PARTIAL_SUCCESS", () => 1);
      const row = await g.sync();
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ rejected: 1 });
      expect((await g.log())[0]).toMatchObject({ error: "Google rejected 1 of 2: invalid format", google: { check: "REJECTED", confirmed: 1, rejected: 1 } });
      expect(await g.audience()).toMatchObject({ failuresInRow: 0, pausedAt: null });
    });

    it("checks again later while Google is processing, and gives up after 24 hours", async () => {
      const g = await googleList();
      answer("PROCESSING");
      const row = await g.sync();
      expect(await checkAudienceRequests(after(row, 31 * MIN))).toMatchObject({ processing: 1 });
      const waiting = await prisma.adAudienceSync.findUniqueOrThrow({ where: { id: row.id } });
      expect(waiting.googleRequestState).toBe("PROCESSING");
      expect(waiting.googleStatusNextAt!.getTime()).toBeGreaterThan(after(row, 70 * MIN).getTime());
      expect((await g.log())[0]).toMatchObject({ google: { check: "PENDING" } });

      expect(await checkAudienceRequests(after(row, 25 * 60 * MIN))).toMatchObject({ expired: 1 });
      expect((await g.log())[0]).toMatchObject({ google: { check: "UNCONFIRMED", confirmed: null, rejected: null } });
      expect(await g.audience()).toMatchObject({ failuresInRow: 0, pausedAt: null });
    });
  });
});
