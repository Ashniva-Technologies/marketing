/** Hidden trigger that fills the Workspace dropdowns. */
const { apiUrl } = require("../lib/api");

module.exports = {
  key: "workspace",
  noun: "Workspace",
  display: { label: "Workspace", description: "Lists workspaces for dropdowns.", hidden: true },
  operation: {
    perform: async (z, bundle) => (await z.request({ url: apiUrl(bundle, "/me") })).data.workspaces,
    sample: { id: "clx0ws", name: "Ashniva Retail" },
  },
};
