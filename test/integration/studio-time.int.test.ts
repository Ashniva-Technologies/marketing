/** Day, week and month bucketing follows the workspace time zone for every time-stamped source. */
import { resetFxMemo, runStudioQuery } from "@ashniva/core";
import type { Prisma } from "@ashniva/db";
import type { QuerySpec } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../helpers/db";
import { createOrg, createUser } from "../helpers/factories";

const reset = () => prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.exchangeRate.deleteMany()]);
const q = (over: Partial<QuerySpec>): QuerySpec => ({ source: "leads", dims: [{ field: "date" }], metrics: ["leads"], filters: [], compare: false, ...over });
const RANGE = { from: "2026-09-28", to: "2026-11-02" };

async function setup(timezone: string) {
  const { org, workspace } = await createOrg(await createUser());
  await prisma.workspace.update({ where: { id: workspace.id }, data: { currency: "USD", timezone } });
  return { org, workspace };
}
const run = (id: string, query: QuerySpec, range = RANGE) => runStudioQuery(id, { query, range }, { today: "2026-12-01" });

beforeEach(async () => {
  await reset();
  resetFxMemo();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

// 2026-10-31T23:30Z is 05:00 on 1 Nov in Kolkata (Sunday 1 Nov), 16:30 on 31 Oct in Los Angeles (PDT) and 23:30 on 31 Oct in UTC.
const EDGE = new Date("2026-10-31T23:30:00Z");

describe.each([
  ["Asia/Kolkata", "2026-11-01"],
  ["UTC", "2026-10-31"],
  ["America/Los_Angeles", "2026-10-31"],
])("%s", (tz, expectedDay) => {
  it("puts leads, calls, website sessions and offline sales on the local day", async () => {
    const { org, workspace } = await setup(tz);
    await prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: "l1", fields: {}, createdTime: EDGE } });
    await prisma.call.create({ data: { orgId: org.id, workspaceId: workspace.id, provider: "twilio", externalId: "c1", startedAt: EDGE, status: "answered", answered: true } });
    await prisma.offlineSale.create({ data: { orgId: org.id, workspaceId: workspace.id, orderId: "o1", orderedAt: EDGE, amount: 10, currency: "USD", customerKey: "e:a", source: "manual" } as never });
    const prop = await prisma.siteProperty.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "s", domain: "x.com", publicKey: `pk_${tz.length}` } });
    await prisma.siteEvent.create({ data: { propertyId: prop.id, visitorId: "v", sessionId: "s", type: "pageview", path: "/", createdAt: EDGE } });
    for (const [source, metric] of [["leads", "leads"], ["calls", "calls"], ["offline_sales", "orders"], ["website", "sessions"]] as const) {
      const r = await run(workspace.id, q({ source, metrics: [metric] }));
      expect(r.rows, `${source} in ${tz}`).toEqual([[expectedDay, 1]]);
    }
  });
});

describe("grains", () => {
  it("week starts on Monday and month on the 1st, both in local time", async () => {
    const { org, workspace } = await setup("Asia/Kolkata");
    const mk = (createdTime: Date) => prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: `l-${Math.random()}`, fields: {}, createdTime } } as Prisma.LeadCreateArgs);
    await mk(new Date("2026-10-25T19:00:00Z")); // 00:30 Mon 26 Oct local: the week of the 26th (UTC says Sunday, the week of the 19th)
    await mk(new Date("2026-10-25T17:00:00Z")); // 22:30 Sun 25 Oct local: the week of the 19th
    await mk(new Date("2026-10-31T19:00:00Z")); // 00:30 Sun 1 Nov local: November
    await mk(new Date("2026-10-31T17:00:00Z")); // 22:30 Sat 31 Oct local: October
    const weekly = await run(workspace.id, q({ dims: [{ field: "date", grain: "week" }] }));
    expect(weekly.rows).toEqual([["2026-10-19", 1], ["2026-10-26", 3]]);
    const monthly = await run(workspace.id, q({ dims: [{ field: "date", grain: "month" }] }));
    expect(monthly.rows).toEqual([["2026-10-01", 3], ["2026-11-01", 1]]);
  });

  it("the range edges are local days: a lead just before local midnight is in, just after the last day is out", async () => {
    const { org, workspace } = await setup("Asia/Kolkata");
    const mk = (createdTime: Date) => prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, externalId: `l-${Math.random()}`, fields: {}, createdTime } });
    await mk(new Date("2026-10-18T18:29:59Z")); // 23:59:59 on the 18th local
    await mk(new Date("2026-10-18T18:30:00Z")); // 00:00:00 on the 19th local: first day in
    await mk(new Date("2026-10-25T18:29:59Z")); // 23:59:59 on the 25th local: last day in
    await mk(new Date("2026-10-25T18:30:00Z")); // the 26th: out
    const r = await run(workspace.id, q({ dims: [] }), { from: "2026-10-19", to: "2026-10-25" });
    expect(r.rows).toEqual([[2]]);
  });
});
