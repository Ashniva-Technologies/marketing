/** Record Offline Sale: POST /workspaces/:id/offline-sales. A sale whose order number was sent before is skipped. */
const { apiUrl } = require("../lib/api");

module.exports = {
  key: "record_offline_sale",
  noun: "Offline Sale",
  display: { label: "Record Offline Sale", description: "Adds a store, POS or phone-order sale. It is matched to a lead or ad click, and the lead is marked Won." },
  operation: {
    inputFields: [
      { key: "workspace_id", label: "Workspace", required: true, dynamic: "workspace.id.name" },
      { key: "order_id", label: "Order / bill number", required: true, helpText: "Unique per sale. Sending the same number again is skipped." },
      { key: "ordered_at", label: "Sale date", required: true, helpText: "e.g. 2026-12-01 18:30 (workspace time zone) or an ISO time." },
      { key: "amount", label: "Amount", type: "number", required: true },
      { key: "currency", label: "Currency", helpText: "Three letters. Empty = the workspace currency." },
      { key: "email", label: "Customer email" },
      { key: "phone", label: "Customer phone" },
      { key: "gclid", label: "Google click id (gclid)" },
      { key: "fbclid", label: "Meta click id (fbclid)" },
      { key: "coupon_code", label: "Coupon code" },
      { key: "location", label: "Store / branch" },
    ],
    perform: async (z, bundle) => {
      const { workspace_id, ...sale } = bundle.inputData;
      for (const k of Object.keys(sale)) if (sale[k] === "" || sale[k] == null) delete sale[k];
      if (sale.amount !== undefined) sale.amount = Number(sale.amount);
      const res = await z.request({ url: apiUrl(bundle, `/workspaces/${encodeURIComponent(workspace_id)}/offline-sales`), method: "POST", body: sale });
      return { id: res.data.import_id, ...res.data };
    },
    sample: { id: "clx0imp", import_id: "clx0imp", created: 1, duplicates: 0, invalid: 0, matched: 1, leads_won: 1, conversions_queued: 1, errors: [] },
  },
};
