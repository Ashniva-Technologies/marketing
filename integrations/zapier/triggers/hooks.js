/**
 * One REST-hook trigger per event. Zapier subscribes (POST /hooks) when a Zap is turned on and unsubscribes
 * (DELETE /hooks/:id) when it is turned off; Ashniva POSTs each event to the Zap's hook URL, signed and retried.
 * performList (GET /events/:event) gives Zapier real recent samples and powers the editor's "Test trigger".
 */
const { apiUrl } = require("../lib/api");

const EVENTS = [
  { key: "lead_created", event: "lead.created", noun: "Lead", label: "New Lead", description: "Triggers when a lead arrives (ad platform form, website form, CRM or API)." },
  { key: "lead_status_changed", event: "lead.status_changed", noun: "Lead", label: "Lead Status Changed", description: "Triggers when a lead's status, value or note changes." },
  { key: "lead_won", event: "lead.won", noun: "Lead", label: "Lead Won", description: "Triggers once when a lead is marked Won." },
  { key: "conversion_sent", event: "conversion.sent", noun: "Conversion", label: "Conversion Sent", description: "Triggers when a conversion was sent to Meta, Google or another ad platform." },
  { key: "alert_fired", event: "alert.fired", noun: "Alert", label: "Alert Fired", description: "Triggers when an alert fires (spend spike, anomaly, budget, lead SLA…)." },
];

const workspaceField = { key: "workspace_id", label: "Workspace", required: false, dynamic: "workspace.id.name", helpText: "Only this workspace's events. Leave empty for every workspace." };

const sample = {
  lead: { id: "lead.created:clx0lead", event: "lead.created", occurred_at: "2026-12-01T10:00:00.000Z", workspace_id: "clx0ws", status: "NEW", name: "Riya Sharma", email: "riya@example.com", phone: "+919876543210", platform: "META", campaign_name: "Diwali Sale", value: null, currency: "INR" },
  conversion: { id: "conversion.sent:clx0conv", event: "conversion.sent", occurred_at: "2026-12-01T10:05:00.000Z", workspace_id: "clx0ws", lead_id: "clx0lead", platform: "META", event_name: "Purchase", value: 25000, currency: "INR" },
  alert: { id: "alert.fired:abc", event: "alert.fired", occurred_at: "2026-12-01T09:00:00.000Z", workspace_id: "clx0ws", type: "anomaly", title: "Spend spiked on Diwali Sale", url: "https://app.ashniva.com/w/clx0ws/alerts" },
};

const makeTrigger = ({ key, event, noun, label, description }) => ({
  key,
  noun,
  display: { label, description },
  operation: {
    type: "hook",
    inputFields: [workspaceField],
    performSubscribe: async (z, bundle) => {
      const res = await z.request({
        url: apiUrl(bundle, "/hooks"),
        method: "POST",
        body: { target_url: bundle.targetUrl, event, workspace_id: bundle.inputData.workspace_id || null, source: "zapier" },
      });
      return res.data; // { id, secret, … }: Zapier keeps it as bundle.subscribeData
    },
    performUnsubscribe: async (z, bundle) => {
      await z.request({ url: apiUrl(bundle, `/hooks/${bundle.subscribeData.id}`), method: "DELETE", skipThrowForStatus: true });
      return {};
    },
    // A delivery: { id, event, occurred_at, workspace_id, data: {…} } → one flat item.
    perform: (z, bundle) => {
      const p = bundle.cleanedRequest || {};
      return [{ ...(p.data || {}), id: p.id, event: p.event, occurred_at: p.occurred_at }];
    },
    performList: async (z, bundle) => {
      const res = await z.request({ url: apiUrl(bundle, `/events/${event}`), params: { limit: 10, ...(bundle.inputData.workspace_id ? { workspace_id: bundle.inputData.workspace_id } : {}) } });
      return res.data.data;
    },
    sample: noun === "Lead" ? { ...sample.lead, id: `${event}:clx0lead`, event } : noun === "Conversion" ? sample.conversion : sample.alert,
  },
});

module.exports = EVENTS.map(makeTrigger);
