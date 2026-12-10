/** Shared helpers: the API address and the key header on every request. */
const apiUrl = (bundle, path) => `${String(bundle.authData.base_url || "https://api.ashniva.com").replace(/\/+$/, "")}/api/v1${path}`;

/** Adds `Authorization: Bearer <key>` to every request. */
const addApiKey = (request, z, bundle) => {
  if (bundle.authData.api_key) request.headers = { ...request.headers, Authorization: `Bearer ${bundle.authData.api_key}` };
  return request;
};

/** Turns API errors into messages Zapier shows the user. */
const handleErrors = (response, z) => {
  if (response.status === 401) throw new z.errors.Error("The API key is invalid or was revoked. Reconnect with a new key.", "AuthenticationError", 401);
  if (response.status === 402) throw new z.errors.Error("API access needs the Agency plan in Ashniva Ads.", "PlanError", 402);
  if (response.status === 429) throw new z.errors.ThrottledError("Rate limited by Ashniva Ads.", 60);
  if (response.status >= 400) {
    const message = response.data && response.data.error ? response.data.error.message : `Ashniva Ads answered ${response.status}.`;
    throw new z.errors.Error(message, "ApiError", response.status);
  }
  return response;
};

module.exports = { apiUrl, addApiKey, handleErrors };
