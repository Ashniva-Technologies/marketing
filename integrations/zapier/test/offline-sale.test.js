/** Record Offline Sale action (node --test, no Zapier runtime). */
const test = require("node:test");
const assert = require("node:assert");
const recordOfflineSale = require("../creates/record-offline-sale");

test("posts the sale to the workspace, dropping empty fields and sending the amount as a number", async () => {
  const calls = [];
  const z = { request: async (req) => (calls.push(req), { data: { import_id: "imp1", created: 1 } }) };
  const out = await recordOfflineSale.operation.perform(z, { authData: { api_key: "ak_live_x", base_url: "https://api.example.test/" }, inputData: { workspace_id: "ws1", order_id: "B-1", ordered_at: "2026-12-01", amount: "2499", email: "", phone: "98765 43210" } });
  assert.deepStrictEqual(calls[0], { url: "https://api.example.test/api/v1/workspaces/ws1/offline-sales", method: "POST", body: { order_id: "B-1", ordered_at: "2026-12-01", amount: 2499, phone: "98765 43210" } });
  assert.strictEqual(out.id, "imp1");
});
