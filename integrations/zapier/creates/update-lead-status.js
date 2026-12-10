/** Update Lead Status: PATCH /leads/:id/status — same effects as a teammate moving the lead (audit, conversions). */
const { apiUrl } = require("../lib/api");

module.exports = {
  key: "update_lead_status",
  noun: "Lead",
  display: { label: "Update Lead Status", description: "Moves a lead to New, Contacted, Qualified, Won or Lost, optionally with a value and note." },
  operation: {
    inputFields: [
      { key: "lead_id", label: "Lead id", required: true, helpText: "The `id` from a New Lead trigger or Create Lead step (not the `lead.created:…` event id)." },
      { key: "status", label: "Status", required: true, choices: ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"] },
      { key: "value", label: "Value", type: "number" },
      { key: "note", label: "Note", type: "text" },
    ],
    perform: async (z, bundle) => {
      const body = { status: bundle.inputData.status };
      if (bundle.inputData.value !== undefined && bundle.inputData.value !== "") body.value = Number(bundle.inputData.value);
      if (bundle.inputData.note) body.note = bundle.inputData.note;
      const res = await z.request({ url: apiUrl(bundle, `/leads/${encodeURIComponent(bundle.inputData.lead_id)}/status`), method: "PATCH", body });
      return { changed: res.data.changed, ...res.data.lead };
    },
    sample: { changed: ["status"], id: "clx0lead", status: "WON", value: 25000 },
  },
};
