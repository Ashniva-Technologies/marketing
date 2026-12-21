/**
 * In-app support through the real app: raising a ticket (with pictures) sends it to Ashniva Desk with the secret key
 * and the person's details, remembers whose it is, and "My tickets" shows only the caller's own with the live status.
 * Desk is a fetch stub; nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

process.env.DESK_API_URL = "https://desk.test/api/v1/";
process.env.DESK_SUPPORT_KEY = "ask_key123.secretvalue";

// A 1×1 picture; the content does not matter, only that its bytes reach Desk as base64.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let fetchMock: ReturnType<typeof vi.fn>;
let deskStatus: string;
let deskDown: boolean;
/** What Desk says with a 404, when a test wants one. */
let deskMissing: string | null;

beforeEach(async () => {
  await resetDb();
  deskStatus = "RECEIVED";
  deskDown = false;
  deskMissing = null;
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (deskDown) throw new Error("connect ECONNREFUSED");
    if (init?.method === "POST") {
      return new Response(JSON.stringify({ ticketId: "11111111-1111-4111-8111-111111111111", key: "T-42", status: "RECEIVED", createdAt: new Date().toISOString(), duplicate: false }), { status: 201 });
    }
    if (deskMissing) return new Response(JSON.stringify({ statusCode: 404, message: deskMissing }), { status: 404 });
    const id = String(url).split("/").pop();
    return new Response(
      JSON.stringify({ ticketId: id, key: "T-42", status: deskStatus, priority: "MEDIUM", title: "Report is stuck", externalReference: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), resolvedAt: null, updates: [{ at: new Date().toISOString(), body: "We are looking into it." }] }),
      { status: 200 },
    );
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const owner = await createUser({ name: "Meera P", email: "meera@example.test" });
  const { org } = await createOrg(owner);
  return { owner, org };
}

type Pic = { data: Buffer; filename: string; contentType: string };

const raise = async (user: { id: string }, orgId: string, pics: Pic[] = []) => {
  const api = await as(user);
  const req = api
    .post("/api/support/tickets")
    .field("title", "Report is stuck")
    .field("description", "The weekly report never finishes downloading.")
    .field("kind", "BUG")
    .field("priority", "HIGH")
    .field("orgId", orgId)
    .field("requestId", "form-0001-abcd")
    .field("context", "/w/abc/reports");
  for (const p of pics) req.attach("files", p.data, { filename: p.filename, contentType: p.contentType });
  return req;
};

describe("in-app support", () => {
  it("says support is on when Desk is set up", async () => {
    const { owner } = await setup();
    const res = await (await as(owner)).get("/api/support/config");
    expect(res.body).toEqual({ enabled: true, unavailableReason: null });
  });

  it("raises a ticket in Desk with the key, the person's details and the pictures", async () => {
    const { owner, org } = await setup();
    const res = await raise(owner, org.id, [{ data: PNG, filename: "screen.png", contentType: "image/png" }]);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ key: "T-42", title: "Report is stuck", progress: "PENDING", live: false });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://desk.test/api/v1/support/tickets");
    expect(init.headers.Authorization).toBe("Bearer ask_key123.secretvalue");
    expect(init.headers["Idempotency-Key"]).toContain(owner.id);
    const sent = JSON.parse(init.body);
    expect(sent).toMatchObject({ title: "Report is stuck", type: "BUG", priority: "HIGH", requesterName: "Meera P", requesterEmail: "meera@example.test", externalUserId: owner.id, context: "/w/abc/reports" });
    expect(sent.attachments).toEqual([{ filename: "screen.png", contentType: "image/png", content: PNG.toString("base64") }]);
    expect(sent.metadata.organization).toBeTruthy();
    // The secret never goes back to the browser.
    expect(JSON.stringify(res.body)).not.toContain("secretvalue");
  });

  it("makes one ticket when the same form is sent twice", async () => {
    const { owner, org } = await setup();
    await raise(owner, org.id);
    await raise(owner, org.id);
    expect(await prisma.supportTicket.count()).toBe(1);
  });

  it("lists only the caller's own tickets, with the live status", async () => {
    const { owner, org } = await setup();
    const other = await createUser({ email: "other@example.test" });
    await addMember(org.id, other, "MANAGER");
    await raise(owner, org.id);
    deskStatus = "IN_DEVELOPMENT";

    const mine = await (await as(owner)).get("/api/support/tickets");
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0]).toMatchObject({ status: "IN_DEVELOPMENT", progress: "IN_PROGRESS", live: true });

    expect((await (await as(other)).get("/api/support/tickets")).body).toEqual([]);
    const id = mine.body[0].id;
    expect((await (await as(other)).get(`/api/support/tickets/${id}`)).status).toBe(404);
  });

  it("shows the team's replies and a solved ticket", async () => {
    const { owner, org } = await setup();
    const created = await raise(owner, org.id);
    deskStatus = "COMPLETED";
    const res = await (await as(owner)).get(`/api/support/tickets/${created.body.id}`);
    expect(res.body).toMatchObject({ progress: "SOLVED", updates: [{ body: "We are looking into it." }] });
  });

  it("keeps showing the last status when Desk cannot be reached", async () => {
    const { owner, org } = await setup();
    await raise(owner, org.id);
    deskDown = true;
    const res = await (await as(owner)).get("/api/support/tickets");
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ status: "RECEIVED", progress: "PENDING", live: false });
  });

  it("says a ticket deleted in Desk was removed, and remembers it", async () => {
    const { owner, org } = await setup();
    const id = (await raise(owner, org.id)).body.id;
    deskStatus = "IN_DEVELOPMENT";
    await (await as(owner)).get("/api/support/tickets");

    deskMissing = "Ticket not found";
    const list = await (await as(owner)).get("/api/support/tickets");
    expect(list.body[0]).toMatchObject({ status: "REMOVED", progress: "REMOVED", priority: null, live: true });
    const detail = await (await as(owner)).get(`/api/support/tickets/${id}`);
    expect(detail.body).toMatchObject({ progress: "REMOVED", updates: [] });

    deskDown = true;
    const offline = await (await as(owner)).get(`/api/support/tickets/${id}`);
    expect(offline.body).toMatchObject({ progress: "REMOVED", live: false });
  });

  it("does not call a ticket removed for any other 404", async () => {
    const { owner, org } = await setup();
    await raise(owner, org.id);

    deskMissing = "Cannot GET /api/v2/support/tickets";
    const list = await (await as(owner)).get("/api/support/tickets");
    expect(list.body[0]).toMatchObject({ progress: "PENDING", live: false });
  });

  it("refuses an organization the person is not in", async () => {
    const { owner } = await setup();
    const stranger = await createUser({ email: "stranger@example.test" });
    const { org: strangerOrg } = await createOrg(stranger);
    expect((await raise(owner, strangerOrg.id)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a file type Desk would not take", async () => {
    const { owner, org } = await setup();
    const res = await raise(owner, org.id, [{ data: Buffer.from("MZ"), filename: "run.exe", contentType: "application/x-msdownload" }]);
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not leak Desk's problems or the key when Desk refuses ours", async () => {
    const { owner, org } = await setup();
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ message: "Invalid credential ask_key123" }), { status: 401 }));
    const res = await raise(owner, org.id);
    expect(res.status).toBe(502);
    expect(res.body.error.message).toBe("Support is not available right now. Please try again later.");
    expect(await prisma.supportTicket.count()).toBe(0);
  });

  it("needs a signed-in user", async () => {
    const request = (await import("supertest")).default;
    const { app } = await import("../helpers/api");
    expect((await request(await app()).get("/api/support/tickets")).status).toBe(401);
  });
});
