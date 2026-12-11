/**
 * Ashniva Ads on Zapier (Zapier Platform CLI app).
 * Triggers: New Lead, Lead Status Changed, Lead Won, Conversion Sent, Alert Fired (REST hooks, with polling samples).
 * Actions: Create Lead, Update Lead Status, Record Offline Sale.
 */
const { version: platformVersion } = require("zapier-platform-core");
const { version } = require("./package.json");
const authentication = require("./authentication");
const { addApiKey, handleErrors } = require("./lib/api");
const hookTriggers = require("./triggers/hooks");
const workspace = require("./triggers/workspace");
const createLead = require("./creates/create-lead");
const updateLeadStatus = require("./creates/update-lead-status");
const recordOfflineSale = require("./creates/record-offline-sale");

const byKey = (list) => Object.fromEntries(list.map((t) => [t.key, t]));

module.exports = {
  version,
  platformVersion,
  authentication,
  beforeRequest: [addApiKey],
  afterResponse: [handleErrors],
  triggers: { ...byKey(hookTriggers), [workspace.key]: workspace },
  creates: { [createLead.key]: createLead, [updateLeadStatus.key]: updateLeadStatus, [recordOfflineSale.key]: recordOfflineSale },
};
