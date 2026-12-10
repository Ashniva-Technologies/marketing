/**
 * Custom auth: the organization's Developer API key (Settings → Developer API in Ashniva Ads, Agency plan).
 * The test call is GET /api/v1/me, which also names the connection after the organization.
 */
const { apiUrl } = require("./lib/api");

module.exports = {
  type: "custom",
  fields: [
    { key: "api_key", label: "API key", required: true, type: "password", helpText: "Create one in Ashniva Ads → Settings → Developer API. It starts with `ak_live_`." },
    { key: "base_url", label: "API address", required: false, default: "https://api.ashniva.com", helpText: "Leave as is unless your team runs its own Ashniva install." },
  ],
  test: async (z, bundle) => {
    const res = await z.request({ url: apiUrl(bundle, "/me") });
    return res.data;
  },
  connectionLabel: "{{organization.name}} ({{key.name}})",
};
