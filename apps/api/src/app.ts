import { loadPlatformSettings } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { config } from "./config";
import { logger } from "./lib/logger";
import { requireAuth, requireSuperAdmin } from "./middleware/auth";
import { adminRouter } from "./modules/admin.routes";
import { alertActionsRouter } from "./modules/alerts.routes";
import { slackCallbackRouter } from "./modules/org-extras.routes";
import { googleExportCallbackRouter } from "./modules/data-exports.routes";
import { crmCallbackRouter, crmWebhookRouter } from "./modules/crm.routes";
import { billingWebhookRouter } from "./modules/billing.routes";
import { filesRouter } from "./modules/files.routes";
import { leadIntakeRouter } from "./modules/lead-intake.routes";
import { whatsappWebhookRouter } from "./modules/whatsapp-inbox.routes";
import { notificationsRouter } from "./modules/notifications.routes";
import { publicDashboardsRouter } from "./modules/dashboards-public.routes";
import { publicApiRouter } from "./modules/public-api.routes";
import { integrationsApiRouter } from "./modules/integrations-api.routes";
import { shopifyWebhooksRouter } from "./modules/shopify-webhooks.routes";
import { publicReportsRouter } from "./modules/reports.routes";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { authRouter } from "./modules/auth.routes";
import { catalogRouter } from "./modules/catalog.routes";
import { oauthRouter } from "./modules/integrations.routes";
import { orgsRouter } from "./modules/orgs.routes";
import { mountSiteCollector } from "./modules/site-collect.routes";
import { mountServerSideTracking } from "./modules/site-server.routes";
import { callLogRouter, mountSiteCalls } from "./modules/site-calls.routes";
import { telephonyWebhookRouter } from "./modules/call-tracking.routes"; // Call tracking
import { mountSiteShare } from "./modules/site-share.routes";
import { landingPublicRouter } from "./modules/landing-public.routes"; // Landing pages
import { mountSitePartial } from "./modules/site-partial.routes"; // Partial form capture
import { workspacesRouter } from "./modules/workspaces.routes";
import { portalHostGuard } from "./lib/portal-host";
import { portalRouter } from "./modules/portal.routes";
import { portalAdminRouter } from "./modules/portal-admin.routes";
import { onboardingAdminRouter } from "./modules/onboarding-admin.routes"; // Client onboarding
import { onboardingPublicRouter } from "./modules/onboarding-public.routes"; // Client onboarding
import { myTasksRouter } from "./modules/client-work.routes";
import { pushRouter } from "./modules/push.routes";
import { loadOrg } from "./middleware/auth";
import { supportRouter } from "./modules/support.routes"; // In-app support (Ashniva Desk)
import { agencyBillingRouter } from "./modules/agency-billing.routes"; // Client billing
import { googleAnalyticsCallbackRouter } from "./modules/measurement.routes"; // GA4 + Search Console sign-in
import { offlineSalesApiRouter } from "./modules/offline-sales-api.routes"; // Offline sales: Developer API
import { shortLinkPublicRouter } from "./modules/short-links.routes"; // Short links / QR codes: public redirect
import { playbooksRouter } from "./modules/playbooks.routes"; // Playbooks
import { workloadRouter } from "./modules/workload.routes"; // Team workload
import { clientHealthOrgRouter, feedbackPublicRouter } from "./modules/client-health.routes"; // Client health overview, feedback survey links

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config().TRUST_PROXY);

  // Postgres cannot store NUL characters: drop encoded NULs (%00) from the path and query string,
  // which is where req.params and req.query come from.
  app.use((req, _res, next) => {
    if (/%00/i.test(req.url)) req.url = req.url.replace(/%00/gi, "");
    next();
  });
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  // Short links (/l/<code>) also work on agency portal domains, so the redirect comes before the portal-host guard
  // (it checks the host itself: a portal domain resolves only its own organization's links).
  app.use("/api/public/l", shortLinkPublicRouter);
  // On an agency's verified client-portal domain only /api/portal/* is served (tenant isolation).
  app.use(portalHostGuard);
  // Any website may send analytics events, so those two routes come before the app-only CORS rule.
  mountSiteCollector(app);
  mountServerSideTracking(app);
  mountSiteCalls(app);
  mountSitePartial(app); // Partial form capture (any website may call it)
  app.use(cors({ origin: config().WEB_URL, credentials: true }));
  // Picks up keys and prices the owner changed in the admin console (cached for a few seconds).
  app.use((_req, _res, next) => {
    loadPlatformSettings().then(() => next(), () => next());
  });
  // The billing webhook needs the raw body for its signature, so it's mounted before the JSON parser.
  app.use("/api/billing/webhook", billingWebhookRouter);
  app.use("/api/inbound/crm", crmWebhookRouter); // CRM webhooks: HubSpot signs the raw body
  app.use("/api/inbound/whatsapp", whatsappWebhookRouter);
  app.use("/api/webhooks/shopify", shopifyWebhooksRouter); // Shopify order webhooks: HMAC over the raw body
  // Postgres cannot store NUL characters, so they are dropped here instead of failing at the database.
  app.use(express.json({ limit: "1mb", reviver: (_key, value) => (typeof value === "string" ? value.replaceAll("\0", "") : value) }));
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === "/api/health" },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
      serializers: { req: (req) => ({ method: req.method, url: req.url.replace(/(lk|cw|ct)_live_[\w-]+/g, "$1_live_…") }), res: (res) => ({ status: res.statusCode }) },
    }),
  );

  app.get("/api/health", async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  app.use("/api/catalog", catalogRouter);
  app.use("/api/auth", authRouter);
  // Slack is not an ad platform, so its callback must come before the generic /api/oauth/:platform/callback.
  app.use("/api/oauth/slack", slackCallbackRouter);
  app.use("/api/oauth/google-export", googleExportCallbackRouter);
  app.use("/api/oauth/crm", crmCallbackRouter);
  app.use("/api/oauth/google-analytics", googleAnalyticsCallbackRouter); // GA4 + Search Console (before the ad-platform callback)
  app.use("/api/oauth", oauthRouter);
  app.use("/api/files", filesRouter);
  mountSiteShare(app);
  app.use("/api/portal/onboarding", onboardingPublicRouter); // Client onboarding link (app host and portal domains)
  app.use("/api/portal/feedback", feedbackPublicRouter); // Feedback (NPS) survey links (app host and portal domains)
  app.use("/api/portal", portalRouter);
  app.use("/api/public/reports", publicReportsRouter);
  app.use("/api/public/dashboards", publicDashboardsRouter); // Dashboard public links and embeds
  app.use("/api/public/pages", landingPublicRouter); // Landing pages: render, form submits, phone codes
  app.use("/api/v1", integrationsApiRouter); // Looker Studio, Zapier / Make (own key check per route)
  app.use("/api/v1", offlineSalesApiRouter); // Offline sales via the Developer API (own key check)
  app.use("/api/v1", publicApiRouter);
  app.use("/api/inbound/calls", callLogRouter);
  app.use("/api/inbound/telephony", telephonyWebhookRouter); // Call tracking: Exotel / Twilio webhooks
  app.use("/api/inbound", leadIntakeRouter);
  app.use("/api/notifications", requireAuth, notificationsRouter);
  app.use("/api/push", requireAuth, pushRouter);
  app.use("/api/support", requireAuth, supportRouter);
  app.use("/api/alert-actions", requireAuth, alertActionsRouter);
  app.use("/api/admin", requireAuth, requireSuperAdmin, adminRouter);
  app.use("/api/orgs/:orgId/portal", requireAuth, loadOrg, portalAdminRouter);
  app.use("/api/orgs/:orgId/onboarding", requireAuth, loadOrg, onboardingAdminRouter); // Client onboarding
  app.use("/api/orgs/:orgId/tasks", requireAuth, loadOrg, myTasksRouter); // My tasks across workspaces
  app.use("/api/orgs/:orgId/client-billing", requireAuth, loadOrg, agencyBillingRouter); // Client billing: agency details, cost rates, profitability
  app.use("/api/orgs/:orgId/playbooks", requireAuth, loadOrg, playbooksRouter); // Playbooks (agency templates)
  app.use("/api/orgs/:orgId/workload", requireAuth, loadOrg, workloadRouter); // Team workload
  app.use("/api/orgs/:orgId/client-health", requireAuth, loadOrg, clientHealthOrgRouter); // Client health: agency-wide table and NPS trend
  app.use("/api/orgs", requireAuth, orgsRouter);
  app.use("/api/workspaces/:workspaceId", requireAuth, workspacesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
