/**
 * Ashniva Ads — Looker Studio Community Connector.
 *
 * Reads four read-only datasets from the Ashniva Developer API with an organization's Developer API key
 * (Settings → Developer API, Agency plan):
 *   campaign_daily  daily spend, impressions, clicks, conversions and value per campaign
 *   leads           leads by day, platform, campaign and status (contact details only when asked)
 *   site_daily      website page views, sessions and visitors per day, channel and UTM tags
 *   lead_roi        spend → leads → won → revenue → ROAS per campaign for the chosen dates
 *
 * Every endpoint is cursor-paged (`next_cursor`); this connector follows the cursor until the end.
 * Reference: https://developers.google.com/looker-studio/connector/reference
 */

var cc = DataStudioApp.createCommunityConnector();
var DEFAULT_BASE_URL = 'https://api.ashniva.com';
var PAGE_SIZE = 5000;
var MAX_PAGES = 200;

// ───────── Auth (API key) ─────────

function getAuthType() {
  return cc.newAuthTypeResponse()
    .setAuthType(cc.AuthType.KEY)
    .setHelpUrl('https://ashniva.com/docs/looker-studio')
    .build();
}

function userProps() {
  return PropertiesService.getUserProperties();
}

function setCredentials(request) {
  var key = request.key;
  if (!key || key.indexOf('ak_live_') !== 0 || !checkKey(key, baseUrl())) {
    return { errorCode: 'INVALID_CREDENTIALS' };
  }
  userProps().setProperty('ashniva.key', key);
  return { errorCode: 'NONE' };
}

function isAuthValid() {
  var key = userProps().getProperty('ashniva.key');
  return !!key && checkKey(key, baseUrl());
}

function resetAuth() {
  userProps().deleteProperty('ashniva.key');
}

function isAdminUser() {
  return false;
}

function baseUrl(configParams) {
  var url = (configParams && configParams.baseUrl) || userProps().getProperty('ashniva.baseUrl') || DEFAULT_BASE_URL;
  return url.replace(/\/+$/, '');
}

function checkKey(key, base) {
  var res = UrlFetchApp.fetch(base + '/api/v1/me', { headers: { Authorization: 'Bearer ' + key }, muteHttpExceptions: true });
  return res.getResponseCode() === 200;
}

// ───────── Config ─────────

function getConfig(request) {
  var config = cc.getConfig();
  config.newInfo().setId('intro').setText('Pick the workspace (its id is in the app address: /w/<workspace id>/…) and the dataset.');
  config.newTextInput().setId('workspaceId').setName('Workspace id').setHelpText('From the address bar: app.ashniva.com/w/<this part>/overview').setAllowOverride(true);
  var dataset = config.newSelectSingle().setId('dataset').setName('Dataset').setAllowOverride(true);
  dataset.addOption(config.newOptionBuilder().setLabel('Campaigns by day').setValue('campaign_daily'));
  dataset.addOption(config.newOptionBuilder().setLabel('Leads').setValue('leads'));
  dataset.addOption(config.newOptionBuilder().setLabel('Website traffic by day').setValue('site_daily'));
  dataset.addOption(config.newOptionBuilder().setLabel('Lead ROI per campaign').setValue('lead_roi'));
  config.newCheckbox().setId('includePii').setName('Include lead contact details (name, email, phone)').setHelpText('Off by default. Only for the Leads dataset; anyone who can view the report will see them.');
  config.newTextInput().setId('baseUrl').setName('API address (optional)').setPlaceholder(DEFAULT_BASE_URL).setHelpText('Only for self-hosted installs.');
  config.setDateRangeRequired(true);
  return config.build();
}

function validate(configParams) {
  if (!configParams || !configParams.workspaceId) throwUser('Enter the workspace id.');
  if (!configParams.dataset) throwUser('Choose a dataset.');
}

function throwUser(message) {
  cc.newUserError().setText(message).throwException();
}

// ───────── Schema ─────────

/** [id, label, type, kind (dimension|metric), aggregation] */
var SCHEMAS = {
  campaign_daily: [
    ['date', 'Date', 'YEAR_MONTH_DAY', 'dimension'],
    ['platform', 'Platform', 'TEXT', 'dimension'],
    ['ad_account_name', 'Ad account', 'TEXT', 'dimension'],
    ['campaign_id', 'Campaign id', 'TEXT', 'dimension'],
    ['campaign_name', 'Campaign', 'TEXT', 'dimension'],
    ['currency', 'Currency', 'TEXT', 'dimension'],
    ['impressions', 'Impressions', 'NUMBER', 'metric', 'SUM'],
    ['clicks', 'Clicks', 'NUMBER', 'metric', 'SUM'],
    ['spend', 'Spend', 'NUMBER', 'metric', 'SUM'],
    ['conversions', 'Conversions', 'NUMBER', 'metric', 'SUM'],
    ['conversion_value', 'Conversion value', 'NUMBER', 'metric', 'SUM'],
    ['video_views', 'Video views', 'NUMBER', 'metric', 'SUM']
  ],
  leads: [
    ['date', 'Date', 'YEAR_MONTH_DAY', 'dimension'],
    ['id', 'Lead id', 'TEXT', 'dimension'],
    ['platform', 'Platform', 'TEXT', 'dimension'],
    ['source', 'Source', 'TEXT', 'dimension'],
    ['campaign_name', 'Campaign', 'TEXT', 'dimension'],
    ['ad_group_name', 'Ad group', 'TEXT', 'dimension'],
    ['ad_name', 'Ad', 'TEXT', 'dimension'],
    ['form_name', 'Form', 'TEXT', 'dimension'],
    ['status', 'Status', 'TEXT', 'dimension'],
    ['quality', 'Quality', 'TEXT', 'dimension'],
    ['score', 'Score', 'NUMBER', 'metric', 'AVG'],
    ['value', 'Value', 'NUMBER', 'metric', 'SUM'],
    ['lead_count', 'Leads', 'NUMBER', 'metric', 'SUM']
  ],
  leads_pii: [
    ['name', 'Name', 'TEXT', 'dimension'],
    ['email', 'Email', 'TEXT', 'dimension'],
    ['phone', 'Phone', 'TEXT', 'dimension']
  ],
  site_daily: [
    ['date', 'Date', 'YEAR_MONTH_DAY', 'dimension'],
    ['site_name', 'Site', 'TEXT', 'dimension'],
    ['site_domain', 'Domain', 'TEXT', 'dimension'],
    ['channel', 'Channel', 'TEXT', 'dimension'],
    ['utm_source', 'UTM source', 'TEXT', 'dimension'],
    ['utm_medium', 'UTM medium', 'TEXT', 'dimension'],
    ['utm_campaign', 'UTM campaign', 'TEXT', 'dimension'],
    ['pageviews', 'Page views', 'NUMBER', 'metric', 'SUM'],
    ['events', 'Events', 'NUMBER', 'metric', 'SUM'],
    ['sessions', 'Sessions', 'NUMBER', 'metric', 'SUM'],
    ['visitors', 'Visitors (per day, not unique across days)', 'NUMBER', 'metric', 'SUM']
  ],
  lead_roi: [
    ['campaign_name', 'Campaign', 'TEXT', 'dimension'],
    ['platform', 'Platform', 'TEXT', 'dimension'],
    ['currency', 'Currency', 'TEXT', 'dimension'],
    ['spend', 'Spend', 'NUMBER', 'metric', 'SUM'],
    ['leads', 'Leads', 'NUMBER', 'metric', 'SUM'],
    ['qualified', 'Qualified', 'NUMBER', 'metric', 'SUM'],
    ['won', 'Won', 'NUMBER', 'metric', 'SUM'],
    ['revenue', 'Revenue', 'NUMBER', 'metric', 'SUM'],
    ['roas', 'ROAS', 'NUMBER', 'metric', 'AVG']
  ]
};

function schemaRows(configParams) {
  var rows = (SCHEMAS[configParams.dataset] || []).slice();
  if (configParams.dataset === 'leads' && configParams.includePii === 'true') rows = rows.concat(SCHEMAS.leads_pii);
  return rows;
}

function buildFields(configParams) {
  var fields = cc.getFields();
  var types = cc.FieldType;
  var agg = cc.AggregationType;
  schemaRows(configParams).forEach(function (f) {
    var field = f[3] === 'metric' ? fields.newMetric() : fields.newDimension();
    field.setId(f[0]).setName(f[1]).setType(types[f[2]]);
    if (f[4]) field.setAggregation(agg[f[4]]);
  });
  if (configParams.dataset === 'campaign_daily' || configParams.dataset === 'site_daily' || configParams.dataset === 'leads') {
    fields.setDefaultDimension('date');
  }
  return fields;
}

function getSchema(request) {
  validate(request.configParams);
  return { schema: buildFields(request.configParams).build() };
}

// ───────── Data ─────────

function fetchAll(configParams, dateRange) {
  var key = userProps().getProperty('ashniva.key');
  var base = baseUrl(configParams) + '/api/v1/workspaces/' + encodeURIComponent(configParams.workspaceId) + '/looker/' + configParams.dataset;
  var query = 'from=' + dateRange.startDate + '&to=' + dateRange.endDate + '&page_size=' + PAGE_SIZE;
  if (configParams.dataset === 'leads') query += '&include_pii=' + (configParams.includePii === 'true' ? 'true' : 'false');
  var rows = [];
  var cursor = null;
  for (var page = 0; page < MAX_PAGES; page++) {
    var url = base + '?' + query + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    var res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + key }, muteHttpExceptions: true });
    var code = res.getResponseCode();
    if (code === 429) {
      Utilities.sleep(2000);
      page--;
      continue;
    }
    if (code !== 200) {
      var message = 'Ashniva answered ' + code + '.';
      try {
        message = JSON.parse(res.getContentText()).error.message || message;
      } catch (e) {}
      throwUser(message);
    }
    var body = JSON.parse(res.getContentText());
    rows = rows.concat(body.data || []);
    cursor = body.next_cursor;
    if (!cursor) break;
  }
  return rows;
}

function toValue(row, id) {
  if (id === 'date') return String(row.date || '').replace(/-/g, '');
  if (id === 'lead_count') return 1;
  var v = row[id];
  return v === null || v === undefined ? '' : v;
}

function getData(request) {
  var configParams = request.configParams;
  validate(configParams);
  var requested = request.fields.map(function (f) { return f.name; });
  var fields = buildFields(configParams).forIds(requested);
  var rows = fetchAll(configParams, request.dateRange);
  return {
    schema: fields.build(),
    rows: rows.map(function (row) {
      return { values: requested.map(function (id) { return toValue(row, id); }) };
    })
  };
}

// Exposed for tests (clasp / local node harness).
if (typeof module !== 'undefined') {
  module.exports = { SCHEMAS: SCHEMAS, toValue: toValue, schemaRows: schemaRows };
}
