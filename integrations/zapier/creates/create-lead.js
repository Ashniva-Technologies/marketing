/** Create Lead: POST /workspaces/:id/leads. Re-sending the same id, email or phone updates the lead. */
const { apiUrl } = require("../lib/api");

module.exports = {
  key: "create_lead",
  noun: "Lead",
  display: { label: "Create Lead", description: "Adds a lead to a workspace (or updates it when the same id, email or phone was sent before)." },
  operation: {
    inputFields: [
      { key: "workspace_id", label: "Workspace", required: true, dynamic: "workspace.id.name" },
      { key: "id", label: "Your id for this lead", required: false, helpText: "Your CRM or form id. Sending it again later updates the same lead." },
      { key: "name", label: "Name" },
      { key: "email", label: "Email" },
      { key: "phone", label: "Phone" },
      { key: "status", label: "Status", choices: ["new", "contacted", "qualified", "won", "lost"] },
      { key: "value", label: "Value", type: "number", helpText: "In the workspace currency." },
      { key: "campaign", label: "Campaign name" },
      { key: "source", label: "Source", helpText: "Short source tag, like website or referral." },
      { key: "gclid", label: "Google click id (gclid)" },
      { key: "note", label: "Note", type: "text" },
      { key: "fields", label: "Other answers", dict: true },
    ],
    perform: async (z, bundle) => {
      const { workspace_id, ...lead } = bundle.inputData;
      const res = await z.request({ url: apiUrl(bundle, `/workspaces/${encodeURIComponent(workspace_id)}/leads`), method: "POST", body: lead });
      return { outcome: res.data.outcome, ...res.data.lead };
    },
    sample: { outcome: "created", id: "clx0lead", status: "NEW", name: "Riya Sharma", email: "riya@example.com" },
  },
};
