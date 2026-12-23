/** Each person's own metric cards on the Overview, per platform. */
import { beforeEach, describe, expect, it } from "vitest";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}/overview/layout`;
  return { owner, made, base, api: await as(owner) };
}

describe("overview layout", () => {
  it("starts on the default set, then keeps what the user saves for that platform only", async () => {
    const { api, base } = await setup();
    const d = await api.get(`${base}?scope=GOOGLE`);
    expect(d.status).toBe(200);
    expect(d.body.custom).toBe(false);
    expect(d.body.cards).toContain("spend");

    const put = await api.put(`${base}?scope=GOOGLE`).send({ cards: ["clicks", "impressions", "cpc", "spend"], graph: ["clicks"] });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ scope: "GOOGLE", cards: ["clicks", "impressions", "cpc", "spend"], graph: ["clicks"], custom: true });

    expect((await api.get(`${base}?scope=GOOGLE`)).body.cards).toEqual(["clicks", "impressions", "cpc", "spend"]);
    // Meta and the all-platforms page are untouched.
    expect((await api.get(`${base}?scope=META`)).body.custom).toBe(false);
    expect((await api.get(base)).body.custom).toBe(false);
  });

  it("drops repeats and refuses an empty set or an unknown platform", async () => {
    const { api, base } = await setup();
    const r = await api.put(`${base}?scope=META`).send({ cards: ["spend", "spend", "ctr"], graph: [] });
    expect(r.body.cards).toEqual(["spend", "ctr"]);
    expect((await api.put(`${base}?scope=META`).send({ cards: [], graph: [] })).status).toBe(400);
    expect((await api.put(`${base}?scope=META`).send({ cards: ["bogus"], graph: [] })).status).toBe(422);
    expect((await api.get(`${base}?scope=NOPE`)).status).toBe(422);
  });

  it("goes back to the default on reset, and is private to each person", async () => {
    const { api, base, made } = await setup();
    await api.put(`${base}?scope=GOOGLE`).send({ cards: ["spend"], graph: ["spend"] });
    const teammate = await createUser();
    await addMember(made.org.id, teammate, "ANALYST", [made.workspace.id]);
    const other = await as(teammate);
    expect((await other.get(`${base}?scope=GOOGLE`)).body.custom).toBe(false);

    const reset = await api.delete(`${base}?scope=GOOGLE`);
    expect(reset.body.custom).toBe(false);
    expect((await api.get(`${base}?scope=GOOGLE`)).body.custom).toBe(false);
  });
});
