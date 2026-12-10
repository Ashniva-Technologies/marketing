/** Unit checks of the trigger and action definitions without Zapier's runtime (node --test). */
const test = require("node:test");
const assert = require("node:assert");
const hooks = require("../triggers/hooks");
const createLead = require("../creates/create-lead");
const updateLeadStatus = require("../creates/update-lead-status");

const bundle = (extra = {}) => ({ authData: { api_key: "ak_live_x", base_url: "https://api.example.test/" }, inputData: {}, ...extra });
const fakeZ = (reply) => {
  const calls = [];
  return { calls, request: async (req) => (calls.push(req), { data: reply }) };
};

test("every event has a REST hook trigger", () => {
  assert.deepStrictEqual(hooks.map((h) => h.key), ["lead_created", "lead_status_changed", "lead_won", "conversion_sent", "alert_fired"]);
  for (const h of hooks) assert.strictEqual(h.operation.type, "hook");
});

test("subscribe posts the Zap's hook URL and event; unsubscribe deletes by id", async () => {
  const z = fakeZ({ id: "sub_1", secret: "whsec_x" });
  const won = hooks.find((h) => h.key === "lead_won");
  const sub = await won.operation.performSubscribe(z, bundle({ targetUrl: "https://hooks.zapier.com/1", inputData: { workspace_id: "ws1" } }));
  assert.strictEqual(sub.id, "sub_1");
  assert.deepStrictEqual(z.calls[0], { url: "https://api.example.test/api/v1/hooks", method: "POST", body: { target_url: "https://hooks.zapier.com/1", event: "lead.won", workspace_id: "ws1", source: "zapier" } });
  await won.operation.performUnsubscribe(z, bundle({ subscribeData: { id: "sub_1" } }));
  assert.strictEqual(z.calls[1].url, "https://api.example.test/api/v1/hooks/sub_1");
  assert.strictEqual(z.calls[1].method, "DELETE");
});

test("a delivery becomes one flat item", () => {
  const items = hooks[0].operation.perform({}, bundle({ cleanedRequest: { id: "lead.created:1", event: "lead.created", occurred_at: "t", data: { id: "1", name: "Asha" } } }));
  assert.deepStrictEqual(items, [{ id: "lead.created:1", name: "Asha", event: "lead.created", occurred_at: "t" }]);
});

test("actions call the right endpoints", async () => {
  const z = fakeZ({ outcome: "created", lead: { id: "l1" }, changed: ["status"] });
  await createLead.operation.perform(z, bundle({ inputData: { workspace_id: "ws1", email: "a@example.com" } }));
  assert.deepStrictEqual(z.calls[0], { url: "https://api.example.test/api/v1/workspaces/ws1/leads", method: "POST", body: { email: "a@example.com" } });
  await updateLeadStatus.operation.perform(z, bundle({ inputData: { lead_id: "l1", status: "WON", value: "500" } }));
  assert.deepStrictEqual(z.calls[1], { url: "https://api.example.test/api/v1/leads/l1/status", method: "PATCH", body: { status: "WON", value: 500 } });
});
