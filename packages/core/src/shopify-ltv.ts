/**
 * Shopify orders → LTV and true ROAS.
 *
 * A connected Shopify store is an ad account (platform SHOPIFY). Its orders are synced incrementally by updated_at
 * (Admin GraphQL API) and kept current by the orders/create, orders/updated and refunds/create webhooks (HMAC
 * checked in the API). Each order is credited to a campaign from its landing page's ad tags or click id, the team's
 * discount-code links, or the same person (email hash) arriving on the tracked site from an ad; the report then
 * compares first-order ROAS with 30/90/180-day LTV ROAS per campaign and platform, with cohorts and refunds netted.
 *
 * Optional (off until switched on per store): each paid order goes to the workspace's Meta and Google conversion
 * destinations as a Purchase with its value, through the same outbox as lead stages. The event id is the Shopify
 * order id, so a browser pixel that sends the order id as its event id is counted once; a website Purchase already
 * recorded under that id is not sent again.
 */
import {
  clickIdOf,
  generateDemoShopifyOrders,
  refundAmountFromWebhook,
  shopifyOrderFromWebhook,
  isConnectorError,
  type ConversionPayload,
  type ShopifyConnector,
  type ShopifyOrderData,
} from "@ashniva/connectors";
import { num, prisma, Prisma, type ShopifyOrder, type ShopifyStore } from "@ashniva/db";
import {
  attributeOrder,
  CampaignIndex,
  COHORT_HISTORY_MONTHS,
  COHORT_MONTHS,
  computeCohorts,
  computeLtv,
  normalizeEmail,
  PLATFORM_INFO,
  planHasFeature,
  platformOfClickId,
  platformOfSource,
  type AttributedBy,
  type CampaignRefLite,
  type LtvOrder,
  type LtvReportDTO,
  type LtvSpend,
  type Platform,
  type PlanId,
  type ShopifyStoreDTO,
  type ShopifyStoreSettingsInput,
} from "@ashniva/shared";
import { CONVERSION_MAX_AGE_MS } from "./conversions";
import { connectors } from "./connectors";
import { sha256 } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { fxContext } from "./fx";
import { enqueueConversion } from "./queue";
import { getConnectorAuth } from "./tokens";
import { offlineLtvOrders } from "./offline-sales";

export const SHOPIFY_WEBHOOK_PATH = "/api/webhooks/shopify";
/** Re-read a little before the cursor: orders updated in the same second as the last one are not missed. */
const CURSOR_OVERLAP_MS = 5 * 60_000;
/** Pages of 50 per run; the cursor keeps the place, so a big first sync finishes over a few runs. */
const PAGES_PER_RUN = 60;
/** How far back an ad visit on the tracked site can explain an order. */
const IDENTITY_LOOKBACK_MS = 30 * 86_400_000;
const PAID_STATUSES = new Set(["PAID", "PARTIALLY_PAID", "PARTIALLY_REFUNDED", "REFUNDED"]);

/** Where Shopify should send webhooks: SHOPIFY_WEBHOOK_URL, else the public app address + the webhook path. */
export function shopifyWebhookUrl() {
  if (process.env.SHOPIFY_WEBHOOK_URL) return process.env.SHOPIFY_WEBHOOK_URL;
  const base = (process.env.OAUTH_REDIRECT_BASE || process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, "");
  return `${base}${SHOPIFY_WEBHOOK_PATH}`;
}

const emailHashOf = (email: string | null) => (email && email.includes("@") ? sha256(normalizeEmail(email)) : null);
const customerKeyOf = (o: ShopifyOrderData, emailHash: string | null) => (o.customerId ? `c:${o.customerId}` : emailHash ? `e:${emailHash}` : `o:${o.externalId}`);
const refundTotal = (refunds: Record<string, number>) => Math.round(Object.values(refunds).reduce((s, v) => s + v, 0) * 100) / 100;

type StoreWithAccount = ShopifyStore & { adAccount: { id: string; orgId: string; workspaceId: string | null; currency: string; externalId: string } };

/** The store row for a Shopify ad account (made on first use). */
export async function ensureShopifyStore(adAccount: { id: string; externalId: string; meta?: unknown }) {
  const meta = (adAccount.meta ?? {}) as { shop?: string };
  const shopDomain = String(meta.shop ?? adAccount.externalId).toLowerCase();
  return prisma.shopifyStore.upsert({ where: { adAccountId: adAccount.id }, create: { adAccountId: adAccount.id, shopDomain }, update: {} });
}

// ───────── Attribution ─────────

interface WorkspaceContext {
  workspaceId: string;
  campaigns: CampaignIndex;
  campaignById: Map<string, CampaignRefLite>;
  propertyIds: string[];
}

async function workspaceContext(workspaceId: string): Promise<WorkspaceContext> {
  const [campaigns, properties] = await Promise.all([
    prisma.campaign.findMany({
      where: { adAccount: { workspaceId }, platform: { not: "SHOPIFY" }, status: { not: "REMOVED" } },
      select: { id: true, externalId: true, name: true, platform: true },
    }),
    prisma.siteProperty.findMany({ where: { workspaceId }, select: { id: true } }),
  ]);
  return {
    workspaceId,
    campaigns: new CampaignIndex(campaigns),
    campaignById: new Map(campaigns.map((c) => [c.id, { id: c.id, platform: c.platform }])),
    propertyIds: properties.map((p) => p.id),
  };
}

/** The campaign a click id was tagged with when it landed on the tracked site. */
async function campaignOfClick(ctx: WorkspaceContext, clickId: string, platform: Platform): Promise<CampaignRefLite | null> {
  if (!ctx.propertyIds.length) return null;
  const seen = await prisma.siteEvent.findFirst({
    where: { propertyId: { in: ctx.propertyIds }, clickId, OR: [{ utmCampaign: { not: null } }, { utmContent: { not: null } }] },
    orderBy: { createdAt: "asc" },
    select: { utmCampaign: true },
  });
  return seen?.utmCampaign ? ctx.campaigns.find(seen.utmCampaign, platform) : null;
}

/** The last ad visit (within 30 days before the order) of a site visitor who typed this email. */
async function identityTouch(ctx: WorkspaceContext, emailHash: string, before: Date): Promise<{ platform: Platform | null; campaignId: string | null } | null> {
  if (!ctx.propertyIds.length) return null;
  const idents = await prisma.siteIdentity.findMany({ where: { propertyId: { in: ctx.propertyIds }, emailHash }, select: { propertyId: true, visitorId: true }, take: 20 });
  if (!idents.length) return null;
  const visit = await prisma.siteEvent.findFirst({
    where: {
      OR: idents.map((i) => ({ propertyId: i.propertyId, visitorId: i.visitorId })),
      type: "pageview",
      createdAt: { lte: before, gte: new Date(before.getTime() - IDENTITY_LOOKBACK_MS) },
      AND: [{ OR: [{ clickIdType: { not: null } }, { channel: "paid" }] }],
    },
    orderBy: { createdAt: "desc" },
    select: { clickIdType: true, utmSource: true, utmCampaign: true },
  });
  if (!visit) return null;
  const platform = platformOfClickId(visit.clickIdType) ?? platformOfSource(visit.utmSource);
  const campaign = visit.utmCampaign ? ctx.campaigns.find(visit.utmCampaign, platform) : null;
  return campaign ? { platform: campaign.platform, campaignId: campaign.id } : platform ? { platform, campaignId: null } : null;
}

async function attribution(ctx: WorkspaceContext, store: Pick<ShopifyStore, "discountCampaigns">, o: ShopifyOrderData, click: { type: string; id: string } | null, emailHash: string | null, orderedAt: Date) {
  const signals = {
    utmSource: o.utm.source ?? o.firstUtm?.source ?? null,
    utmMedium: o.utm.medium ?? o.firstUtm?.medium ?? null,
    utmCampaign: o.utm.campaign ?? o.firstUtm?.campaign ?? null,
    utmId: o.utm.id,
    clickIdType: click?.type ?? null,
    clickId: click?.id ?? null,
    discountCodes: o.discountCodes,
    referrerUrl: o.referrerUrl,
  };
  const clickPlatform = platformOfClickId(click?.type);
  const base = {
    campaigns: ctx.campaigns,
    campaignById: ctx.campaignById,
    discountCampaigns: (store.discountCampaigns ?? {}) as Record<string, string>,
    campaignOfClick: click && clickPlatform ? await campaignOfClick(ctx, click.id, clickPlatform) : null,
  };
  const first = attributeOrder(signals, base);
  // Only look the person up on the site when the order itself names no campaign.
  if (first.campaignId || !emailHash) return first;
  const touch = await identityTouch(ctx, emailHash, orderedAt);
  if (!touch) return first;
  if (first.platform && touch.platform !== first.platform) return first;
  if (first.attributedBy === "click_id" || first.attributedBy === "discount_code") return touch.campaignId ? { ...first, campaignId: touch.campaignId } : first;
  return attributeOrder(signals, { ...base, identityTouch: touch });
}

// ───────── Ingest ─────────

export interface IngestResult {
  created: number;
  updated: number;
  purchasesQueued: number;
}

/** Saves orders (new or changed), credits them, marks each customer's first order and queues Purchase conversions. */
export async function ingestShopifyOrders(store: StoreWithAccount, orders: ShopifyOrderData[]): Promise<IngestResult> {
  const result: IngestResult = { created: 0, updated: 0, purchasesQueued: 0 };
  const workspaceId = store.adAccount.workspaceId;
  if (!workspaceId || !orders.length) return result;
  const ctx = await workspaceContext(workspaceId);
  const keys = new Set<string>();
  const touched: string[] = [];
  const refundsChanged: string[] = [];
  const existing = new Map(
    (await prisma.shopifyOrder.findMany({ where: { storeId: store.id, externalId: { in: orders.map((o) => o.externalId) } } })).map((o) => [o.externalId, o]),
  );

  for (const o of orders) {
    const before = existing.get(o.externalId);
    // An older copy (a late webhook after a newer sync) never overwrites newer data.
    if (before && before.shopUpdatedAt.getTime() > Date.parse(o.updatedAt)) continue;
    const emailHash = emailHashOf(o.email) ?? before?.emailHash ?? null;
    const customerKey = customerKeyOf(o, emailHash);
    const orderedAt = new Date(o.processedAt ?? o.createdAt);
    const click = clickIdOf(o.landingUrl);
    const credit = await attribution(ctx, store, o, click, emailHash, orderedAt);
    const refunds: Record<string, number> = { ...((before?.refunds ?? {}) as Record<string, number>) };
    for (const r of o.refunds) refunds[r.id] = Math.round(r.amount * 100) / 100;
    const refundedAmount = refundTotal(refunds);
    const data = {
      name: o.name,
      customerKey,
      emailHash,
      orderedAt,
      shopUpdatedAt: new Date(o.updatedAt),
      cancelledAt: o.cancelledAt ? new Date(o.cancelledAt) : null,
      test: o.test,
      currency: o.currency,
      totalPrice: o.totalPrice,
      refundedAmount,
      refunds,
      financialStatus: o.financialStatus,
      sourceName: o.sourceName,
      landingUrl: o.landingUrl?.slice(0, 2000) ?? null,
      referrerUrl: o.referrerUrl?.slice(0, 2000) ?? null,
      utmSource: o.utm.source,
      utmMedium: o.utm.medium,
      utmCampaign: o.utm.campaign,
      utmContent: o.utm.content,
      utmTerm: o.utm.term,
      clickIdType: click?.type ?? null,
      clickId: click?.id ?? null,
      discountCodes: o.discountCodes.slice(0, 20),
      platform: credit.platform,
      campaignId: credit.campaignId,
      attributedBy: credit.attributedBy,
      channel: credit.channel,
    };
    const saved = await prisma.shopifyOrder.upsert({
      where: { storeId_externalId: { storeId: store.id, externalId: o.externalId } },
      create: { storeId: store.id, externalId: o.externalId, ...data },
      update: data,
    });
    if (before) result.updated++;
    else result.created++;
    keys.add(customerKey);
    if (before?.customerKey && before.customerKey !== customerKey) keys.add(before.customerKey);
    touched.push(saved.id);
    if (before && num(before.refundedAmount) !== refundedAmount && before.purchaseQueuedAt) refundsChanged.push(saved.id);
  }
  await markFirstOrders(store.id, [...keys]);
  result.purchasesQueued = await queueShopifyPurchases(store, touched);
  if (refundsChanged.length) await queueRefundRestatements(store, refundsChanged);
  return result;
}

/** Each customer's earliest real order (not a test, not cancelled) is their first; the rest are repeats. */
export async function markFirstOrders(storeId: string, customerKeys: string[]) {
  if (!customerKeys.length) return;
  for (let i = 0; i < customerKeys.length; i += 500) {
    const keys = customerKeys.slice(i, i + 500);
    await prisma.$transaction([
      prisma.$executeRaw`UPDATE "shopify_orders" SET "isFirstOrder" = false WHERE "storeId" = ${storeId} AND "customerKey" = ANY(${keys}::text[]) AND "isFirstOrder" = true`,
      prisma.$executeRaw`UPDATE "shopify_orders" o SET "isFirstOrder" = true FROM (
          SELECT DISTINCT ON ("customerKey") id FROM "shopify_orders"
          WHERE "storeId" = ${storeId} AND "customerKey" = ANY(${keys}::text[]) AND test = false AND "cancelledAt" IS NULL
          ORDER BY "customerKey", "orderedAt", id
        ) f WHERE o.id = f.id`,
    ]);
  }
}

/** A refund Shopify announced on its own (refunds/create). The order's sync or orders/updated brings the rest. */
export async function applyShopifyRefund(store: StoreWithAccount, orderExternalId: string, refund: { id: string; amount: number }) {
  const order = await prisma.shopifyOrder.findUnique({ where: { storeId_externalId: { storeId: store.id, externalId: orderExternalId } } });
  if (!order) return false;
  const refunds = { ...((order.refunds ?? {}) as Record<string, number>), [refund.id]: Math.round(refund.amount * 100) / 100 };
  const refundedAmount = refundTotal(refunds);
  if (refundedAmount === num(order.refundedAmount)) return true;
  await prisma.shopifyOrder.update({ where: { id: order.id }, data: { refunds, refundedAmount } });
  if (order.purchaseQueuedAt) await queueRefundRestatements(store, [order.id]);
  return true;
}

// ───────── Purchase conversions (opt-in) ─────────

const orgSelect = { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } as const;

async function purchaseDestinations(workspaceId: string) {
  const destinations = await prisma.conversionDestination.findMany({
    where: { workspaceId, platform: { in: ["META", "GOOGLE"] }, enabled: true, pausedAt: null },
    include: { workspace: { select: { org: { select: orgSelect } } }, connection: { select: { mode: true } } },
  });
  return destinations.filter((d) => !isOrgLocked(d.workspace.org) && planHasFeature(d.workspace.org.plan as PlanId, "conversions_api"));
}

const purchaseEventId = (o: Pick<ShopifyOrder, "externalId">) => o.externalId;

/** Queues a Purchase for each newly paid order of a store that sends purchases. Returns how many were queued. */
export async function queueShopifyPurchases(store: StoreWithAccount, orderIds: string[]): Promise<number> {
  if (!store.sendPurchases || !orderIds.length || !store.adAccount.workspaceId) return 0;
  const destinations = await purchaseDestinations(store.adAccount.workspaceId);
  if (!destinations.length) return 0;
  const orders = await prisma.shopifyOrder.findMany({
    where: { id: { in: orderIds }, purchaseQueuedAt: null, test: false, cancelledAt: null, orderedAt: { gte: new Date(Date.now() - CONVERSION_MAX_AGE_MS) } },
  });
  let queued = 0;
  for (const o of orders) {
    if (!PAID_STATUSES.has((o.financialStatus ?? "").toUpperCase())) continue;
    const value = Math.max(0, Math.round((num(o.totalPrice) - num(o.refundedAmount)) * 100) / 100);
    for (const d of destinations) {
      const google = d.platform === "GOOGLE";
      const user_data: ConversionPayload["user_data"] = {};
      const matchKeys: string[] = [];
      let gclid: string | null = null;
      if (google) {
        gclid = o.clickIdType === "gclid" ? o.clickId : null;
        if (!gclid) continue;
        matchKeys.push("gclid");
      } else {
        if (o.emailHash) {
          user_data.em = [o.emailHash];
          matchKeys.push("email");
        }
        if (o.clickIdType === "fbclid" && o.clickId) {
          user_data.fbc = `fb.1.${o.orderedAt.getTime()}.${o.clickId}`;
          matchKeys.push("fbc");
        }
        if (o.customerKey) user_data.external_id = [sha256(o.customerKey)];
        if (!matchKeys.length) continue;
      }
      const eventId = purchaseEventId(o);
      const payload: ConversionPayload = {
        event_name: "Purchase",
        event_time: Math.floor(o.orderedAt.getTime() / 1000),
        event_id: eventId,
        action_source: "website",
        ...(o.landingUrl && /^https?:\/\//.test(o.landingUrl) ? { event_source_url: o.landingUrl.slice(0, 1000) } : {}),
        ...(gclid ? { gclid } : {}),
        user_data: google ? {} : user_data,
        custom_data: { value, currency: o.currency },
      };
      try {
        const row = await prisma.conversionEvent.create({
          data: {
            destinationId: d.id,
            workspaceId: store.adAccount.workspaceId,
            leadId: null,
            stage: "WON",
            eventId,
            eventName: "Purchase",
            eventTime: o.orderedAt,
            payload: payload as unknown as Prisma.InputJsonValue,
            matchKeys,
            simulated: d.connection?.mode === "DEMO" && !d.tokenEnc,
            status: "QUEUED",
          },
        });
        void enqueueConversion(row.id).catch((err) => console.error("[shopify] could not queue purchase", row.id, err));
        queued++;
      } catch (err) {
        // The pixel's twin (same order id as event id) or an earlier run already recorded it: never twice.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }
    await prisma.shopifyOrder.update({ where: { id: o.id }, data: { purchaseQueuedAt: new Date() } });
  }
  return queued;
}

/**
 * Refunds after a Purchase went out: Google gets the order's value restated (same order id, an adjustment), so its
 * ROAS stays net of refunds. Meta has no way to change a sent event, so nothing goes there.
 */
async function queueRefundRestatements(store: StoreWithAccount, orderIds: string[]) {
  if (!store.adAccount.workspaceId) return;
  const google = (await purchaseDestinations(store.adAccount.workspaceId)).find((d) => d.platform === "GOOGLE");
  if (!google) return;
  for (const o of await prisma.shopifyOrder.findMany({ where: { id: { in: orderIds } } })) {
    const sent = await prisma.conversionEvent.findUnique({ where: { destinationId_eventId: { destinationId: google.id, eventId: purchaseEventId(o) } } });
    const before = sent?.payload as unknown as ConversionPayload | null;
    if (!sent || !before?.gclid || sent.status === "FAILED" || sent.status === "SKIPPED") continue;
    const refunds = Object.keys((o.refunds ?? {}) as Record<string, number>).sort();
    const value = Math.max(0, Math.round((num(o.totalPrice) - num(o.refundedAmount)) * 100) / 100);
    const eventId = `${purchaseEventId(o)}-r${refunds.length}`;
    try {
      const row = await prisma.conversionEvent.create({
        data: {
          destinationId: google.id,
          workspaceId: store.adAccount.workspaceId,
          stage: "WON",
          eventId,
          eventName: "Purchase",
          eventTime: sent.eventTime,
          payload: { ...before, event_id: eventId, adjust_order_id: purchaseEventId(o), custom_data: { value, currency: o.currency } } as unknown as Prisma.InputJsonValue,
          matchKeys: sent.matchKeys,
          simulated: sent.simulated,
          status: "QUEUED",
        },
      });
      void enqueueConversion(row.id).catch((err) => console.error("[shopify] could not queue restatement", row.id, err));
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
}

// ───────── Sync ─────────

export interface ShopifySyncResult {
  storeId: string;
  orders: number;
  created: number;
  updated: number;
  purchasesQueued: number;
  webhooks?: string;
  error?: string;
}

const storeInclude = { adAccount: { select: { id: true, orgId: true, workspaceId: true, currency: true, externalId: true, meta: true, connection: true } } } as const;

/**
 * Brings one store's orders up to date: everything changed since the cursor (sample stores: the generated sample
 * orders). Registers the order webhooks once. Records the outcome on the store; throws only on unexpected errors.
 */
export async function syncShopifyStore(adAccountId: string, now = new Date()): Promise<ShopifySyncResult> {
  const account = await prisma.adAccount.findUnique({ where: { id: adAccountId }, include: { connection: true } });
  if (!account || account.platform !== "SHOPIFY") throw new Error(`Shopify store ${adAccountId} not found`);
  const base = await ensureShopifyStore(account);
  const store = (await prisma.shopifyStore.findUniqueOrThrow({ where: { id: base.id }, include: storeInclude })) as unknown as StoreWithAccount;
  const out: ShopifySyncResult = { storeId: store.id, orders: 0, created: 0, updated: 0, purchasesQueued: 0 };
  if (!account.workspaceId || account.connection.status === "REVOKED") return out;

  const add = (r: IngestResult, n: number) => {
    out.orders += n;
    out.created += r.created;
    out.updated += r.updated;
    out.purchasesQueued += r.purchasesQueued;
  };

  try {
    if (account.connection.mode === "DEMO") {
      const campaigns = await prisma.campaign.findMany({
        where: { adAccount: { workspaceId: account.workspaceId }, platform: { not: "SHOPIFY" } },
        select: { externalId: true, name: true, platform: true },
        orderBy: { externalId: "asc" },
      });
      const orders = generateDemoShopifyOrders(account.externalId, campaigns, account.currency, now).filter((o) => !store.ordersCursorAt || Date.parse(o.updatedAt) >= store.ordersCursorAt.getTime() - CURSOR_OVERLAP_MS);
      for (let i = 0; i < orders.length; i += 200) add(await ingestShopifyOrders(store, orders.slice(i, i + 200)), Math.min(200, orders.length - i));
      const last = orders.at(-1);
      await prisma.shopifyStore.update({
        where: { id: store.id },
        data: { ordersCursorAt: last ? new Date(last.updatedAt) : store.ordersCursorAt, lastSyncAt: now, lastSyncError: null, ordersSynced: { increment: out.created } },
      });
      return out;
    }

    const auth = await getConnectorAuth(account.connection);
    const shopify = connectors().get("SHOPIFY") as unknown as ShopifyConnector;
    if (!store.webhooksAt) {
      try {
        const res = await shopify.ensureOrderWebhooks(auth, shopifyWebhookUrl());
        await prisma.shopifyStore.update({ where: { id: store.id }, data: { webhooksAt: now, webhookError: null } });
        out.webhooks = res.created.length ? `registered ${res.created.join(", ")}` : "already registered";
      } catch (err) {
        // Webhooks need a public HTTPS address; without them the scheduled sync still keeps orders current.
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        await prisma.shopifyStore.update({ where: { id: store.id }, data: { webhookError: message } });
        out.webhooks = `not registered: ${message}`;
      }
    }
    const since = store.ordersCursorAt ? new Date(store.ordersCursorAt.getTime() - CURSOR_OVERLAP_MS) : null;
    let cursor: string | null = null;
    let newest = store.ordersCursorAt;
    for (let page = 0; page < PAGES_PER_RUN; page++) {
      const res = await shopify.fetchOrders(auth, { updatedSince: since, after: cursor });
      add(await ingestShopifyOrders(store, res.orders), res.orders.length);
      for (const o of res.orders) {
        const at = new Date(o.updatedAt);
        if (!newest || at > newest) newest = at;
      }
      // Progress is kept page by page, so a failure later on doesn't redo this page.
      await prisma.shopifyStore.update({ where: { id: store.id }, data: { ordersCursorAt: newest } });
      cursor = res.cursor;
      if (!cursor) break;
    }
    await prisma.shopifyStore.update({ where: { id: store.id }, data: { lastSyncAt: now, lastSyncError: null, ordersSynced: { increment: out.created } } });
    return out;
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    await prisma.shopifyStore.update({ where: { id: store.id }, data: { lastSyncAt: now, lastSyncError: message, ordersSynced: { increment: out.created } } });
    if (isConnectorError(err)) return { ...out, error: message };
    throw err;
  }
}

export const SAMPLE_SHOP_DOMAIN = "ashniva-retail.myshopify.com";

/**
 * A sample store for the workspace (a DEMO Shopify connection, removed with the rest of the sample data), with
 * generated orders credited to the workspace's campaigns. Returns the first sync's result.
 */
export async function createSampleShopifyStore(orgId: string, workspaceId: string, userId: string | null, now = new Date()) {
  const ws = await prisma.workspace.findFirstOrThrow({ where: { id: workspaceId, orgId }, select: { currency: true, timezone: true } });
  const connection = await prisma.platformConnection.upsert({
    where: { orgId_platform_externalUserId: { orgId, platform: "SHOPIFY", externalUserId: "sample-shopify" } },
    create: { orgId, platform: "SHOPIFY", mode: "DEMO", externalUserId: "sample-shopify", externalUserName: "Sample data", scopes: [], createdById: userId },
    update: { status: "ACTIVE" },
  });
  const account = await prisma.adAccount.upsert({
    where: { orgId_platform_externalId: { orgId, platform: "SHOPIFY", externalId: SAMPLE_SHOP_DOMAIN } },
    create: { orgId, connectionId: connection.id, workspaceId, platform: "SHOPIFY", externalId: SAMPLE_SHOP_DOMAIN, name: "Ashniva Retail (sample store)", currency: ws.currency, timezone: ws.timezone, status: "ACTIVE", meta: { shop: SAMPLE_SHOP_DOMAIN, sample: true } },
    update: { workspaceId, connectionId: connection.id },
  });
  return syncShopifyStore(account.id, now);
}

/** Every store in a workspace on an active plan. Run by the worker every 30 minutes. */
export async function syncDueShopifyStores(now = new Date()) {
  const accounts = await prisma.adAccount.findMany({
    where: { platform: "SHOPIFY", workspaceId: { not: null }, connection: { status: "ACTIVE" } },
    select: { id: true, org: { select: orgSelect } },
  });
  let synced = 0;
  let failed = 0;
  for (const a of accounts.filter((x) => !isOrgLocked(x.org))) {
    const r = await syncShopifyStore(a.id, now).catch((err: unknown) => ({ error: String(err) }));
    if ("error" in r && r.error) failed++;
    else synced++;
  }
  return { stores: accounts.length, synced, failed };
}

// ───────── Webhooks ─────────

export type ShopifyWebhookOutcome = "applied" | "duplicate" | "ignored" | "unknown_shop";

/**
 * One verified webhook (the API checked its HMAC). Applied to every workspace store with that domain; a webhook
 * id seen before is ignored, so Shopify's retries change nothing. Also handles the mandatory privacy topics.
 */
export async function handleShopifyWebhook(input: { topic: string; shopDomain: string; webhookId: string | null; body: Record<string, any> }): Promise<ShopifyWebhookOutcome> {
  const shopDomain = input.shopDomain.toLowerCase();
  if (input.webhookId) {
    try {
      await prisma.shopifyWebhookReceipt.create({ data: { webhookId: input.webhookId.slice(0, 200), shopDomain, topic: input.topic } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return "duplicate";
      throw err;
    }
  }
  try {
    return await applyShopifyWebhook(input.topic, shopDomain, input.body);
  } catch (err) {
    // Not applied: forget the receipt so Shopify's retry is processed.
    if (input.webhookId) await prisma.shopifyWebhookReceipt.deleteMany({ where: { webhookId: input.webhookId.slice(0, 200) } }).catch(() => undefined);
    throw err;
  }
}

async function applyShopifyWebhook(topic: string, shopDomain: string, body: Record<string, any>): Promise<ShopifyWebhookOutcome> {
  const input = { topic, body };
  const stores = (await prisma.shopifyStore.findMany({ where: { shopDomain }, include: storeInclude })) as unknown as StoreWithAccount[];
  if (!stores.length) return "unknown_shop";
  switch (input.topic) {
    case "orders/create":
    case "orders/updated":
    case "orders/paid":
    case "orders/cancelled": {
      const order = shopifyOrderFromWebhook(input.body);
      for (const s of stores) await ingestShopifyOrders(s, [order]);
      return "applied";
    }
    case "refunds/create": {
      const orderId = input.body.order_id != null ? String(input.body.order_id) : null;
      if (!orderId) return "ignored";
      for (const s of stores) await applyShopifyRefund(s, orderId, { id: String(input.body.id), amount: refundAmountFromWebhook(input.body) });
      return "applied";
    }
    case "customers/redact": {
      // Forget the person: drop the email hash and the customer link from their orders.
      const customerId = input.body.customer?.id != null ? String(input.body.customer.id) : null;
      const emailHash = emailHashOf(input.body.customer?.email ?? null);
      for (const s of stores) {
        const keys = [customerId ? `c:${customerId}` : null, emailHash ? `e:${emailHash}` : null].filter((k): k is string => !!k);
        if (keys.length) await prisma.shopifyOrder.updateMany({ where: { storeId: s.id, OR: [{ customerKey: { in: keys } }, ...(emailHash ? [{ emailHash }] : [])] }, data: { emailHash: null, customerKey: null, isFirstOrder: false } });
      }
      return "applied";
    }
    case "shop/redact": {
      for (const s of stores) await prisma.shopifyOrder.deleteMany({ where: { storeId: s.id } });
      return "applied";
    }
    case "customers/data_request":
      // Only an email hash is kept per order; nothing else to hand over.
      return "applied";
    default:
      return "ignored";
  }
}

// ───────── Settings and report ─────────

function storeDTO(s: StoreWithAccount & { adAccount: { name?: string; connection?: { mode: string; scopes: string[] } } }): ShopifyStoreDTO {
  const conn = s.adAccount.connection;
  return {
    id: s.id,
    adAccountId: s.adAccountId,
    name: s.adAccount.name ?? s.shopDomain,
    shopDomain: s.shopDomain,
    currency: s.adAccount.currency,
    mode: conn?.mode === "DEMO" ? "DEMO" : "LIVE",
    ordersSynced: s.ordersSynced,
    lastSyncAt: s.lastSyncAt?.toISOString() ?? null,
    lastSyncError: s.lastSyncError,
    webhooksAt: s.webhooksAt?.toISOString() ?? null,
    webhookError: s.webhookError,
    sendPurchases: s.sendPurchases,
    discountCampaigns: (s.discountCampaigns ?? {}) as Record<string, string>,
    hasOrderAccess: conn?.mode === "DEMO" || !conn?.scopes.length || conn.scopes.includes("read_orders"),
  };
}

/** The workspace's stores, made on first use for every Shopify ad account in it. */
export async function workspaceShopifyStores(workspaceId: string): Promise<ShopifyStoreDTO[]> {
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId, platform: "SHOPIFY", connection: { status: { not: "REVOKED" } } } });
  for (const a of accounts) await ensureShopifyStore(a);
  const stores = await prisma.shopifyStore.findMany({
    where: { adAccountId: { in: accounts.map((a) => a.id) } },
    include: { adAccount: { select: { id: true, orgId: true, workspaceId: true, currency: true, externalId: true, name: true, connection: { select: { mode: true, scopes: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  return stores.map((s) => storeDTO(s as never));
}

export async function updateShopifyStoreSettings(workspaceId: string, storeId: string, input: ShopifyStoreSettingsInput) {
  const store = await prisma.shopifyStore.findFirst({ where: { id: storeId, adAccount: { workspaceId } } });
  if (!store) return null;
  let discountCampaigns: Record<string, string> | undefined;
  if (input.discountCampaigns) {
    const ids = [...new Set(Object.values(input.discountCampaigns))];
    const known = new Set((await prisma.campaign.findMany({ where: { id: { in: ids }, adAccount: { workspaceId } }, select: { id: true } })).map((c) => c.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) throw new Error(`Unknown campaign: ${unknown[0]}`);
    discountCampaigns = Object.fromEntries(Object.entries(input.discountCampaigns).map(([code, id]) => [code.trim().toUpperCase(), id]));
  }
  await prisma.shopifyStore.update({
    where: { id: store.id },
    data: {
      ...(input.sendPurchases !== undefined ? { sendPurchases: input.sendPurchases } : {}),
      ...(discountCampaigns ? { discountCampaigns } : {}),
    },
  });
  // Codes changed: credit the store's orders again (cheap: attribution runs from what is stored).
  if (discountCampaigns) await reattributeStore(store.id);
  return (await workspaceShopifyStores(workspaceId)).find((s) => s.id === store.id) ?? null;
}

/** Re-credits stored orders after the attribution inputs changed (discount-code links). */
async function reattributeStore(storeId: string) {
  const store = (await prisma.shopifyStore.findUniqueOrThrow({ where: { id: storeId }, include: storeInclude })) as unknown as StoreWithAccount;
  if (!store.adAccount.workspaceId) return;
  const ctx = await workspaceContext(store.adAccount.workspaceId);
  let after: string | undefined;
  for (;;) {
    const batch = await prisma.shopifyOrder.findMany({ where: { storeId }, orderBy: { id: "asc" }, take: 500, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
    if (!batch.length) break;
    for (const o of batch) {
      const data: ShopifyOrderData = {
        externalId: o.externalId, name: o.name, email: null, customerId: null, createdAt: o.orderedAt.toISOString(), processedAt: o.orderedAt.toISOString(),
        updatedAt: o.shopUpdatedAt.toISOString(), cancelledAt: o.cancelledAt?.toISOString() ?? null, test: o.test, currency: o.currency, totalPrice: num(o.totalPrice),
        financialStatus: o.financialStatus, sourceName: o.sourceName, discountCodes: o.discountCodes, landingUrl: o.landingUrl, referrerUrl: o.referrerUrl,
        utm: { source: o.utmSource, medium: o.utmMedium, campaign: o.utmCampaign, content: o.utmContent, term: o.utmTerm, id: utmIdOf(o.landingUrl) },
        firstUtm: null, refunds: [],
      };
      const click = o.clickIdType && o.clickId ? { type: o.clickIdType, id: o.clickId } : null;
      const credit = await attribution(ctx, store, data, click, o.emailHash, o.orderedAt);
      if (credit.campaignId !== o.campaignId || credit.platform !== o.platform || credit.attributedBy !== o.attributedBy) {
        await prisma.shopifyOrder.update({ where: { id: o.id }, data: { platform: credit.platform, campaignId: credit.campaignId, attributedBy: credit.attributedBy, channel: credit.channel } });
      }
    }
    after = batch.at(-1)!.id;
  }
}

function utmIdOf(landing: string | null) {
  if (!landing) return null;
  try {
    return new URL(landing, "https://shop.invalid").searchParams.get("utm_id");
  } catch {
    return null;
  }
}

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** First-order ROAS against 30/90/180-day LTV ROAS per campaign, platform and channel, plus cohorts. */
export async function shopifyLtvReport(workspaceId: string, range: { from: string; to: string }, now = new Date()): Promise<LtvReportDTO> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true } });
  const stores = await workspaceShopifyStores(workspaceId);
  const storeIds = stores.map((s) => s.id);
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId, connection: { status: { not: "REVOKED" } } }, select: { id: true, currency: true, platform: true } });
  const cohortStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (COHORT_HISTORY_MONTHS - 1), 1));
  const earliest = isoDay(new Date(Math.min(Date.parse(`${range.from}T00:00:00Z`), cohortStart.getTime())));
  const fx = await fxContext(ws.currency, accounts, { from: earliest, to: isoDay(now) });
  const storeAccount = new Map(stores.map((s) => [s.id, s.adAccountId]));

  const realOrder = { storeId: { in: storeIds }, test: false, cancelledAt: null } as const;
  const toLtv = (o: Pick<ShopifyOrder, "storeId" | "customerKey" | "orderedAt" | "totalPrice" | "refundedAmount" | "isFirstOrder" | "campaignId" | "platform" | "channel">): LtvOrder => {
    const f = fx.accountFactor(storeAccount.get(o.storeId) ?? "", o.orderedAt);
    const refunded = num(o.refundedAmount) * f;
    return {
      customerKey: `${o.storeId}|${o.customerKey}`,
      orderedAt: o.orderedAt,
      net: Math.max(0, num(o.totalPrice) * f - refunded),
      refunded,
      isFirst: o.isFirstOrder,
      campaignId: o.campaignId,
      platform: o.platform,
      channel: o.channel,
    };
  };
  const select = { storeId: true, customerKey: true, orderedAt: true, totalPrice: true, refundedAmount: true, isFirstOrder: true, campaignId: true, platform: true, channel: true, attributedBy: true } as const;
  const ordersOf = async (fromAt: Date, toAt: Date, horizonDays: number) => {
    const firsts = await prisma.shopifyOrder.findMany({ where: { ...realOrder, isFirstOrder: true, orderedAt: { gte: fromAt, lt: toAt } }, select });
    const keys = [...new Set(firsts.map((o) => o.customerKey).filter((k): k is string => !!k))];
    const rest: typeof firsts = [];
    for (let i = 0; i < keys.length; i += 1000) {
      rest.push(...(await prisma.shopifyOrder.findMany({
        where: { ...realOrder, isFirstOrder: false, customerKey: { in: keys.slice(i, i + 1000) }, orderedAt: { gte: fromAt, lt: new Date(toAt.getTime() + horizonDays * DAY) } },
        select,
      })));
    }
    return { firsts, all: [...firsts, ...rest] };
  };
  // Store / POS sales imported as offline sales count as customers and orders too (see offline-sales.ts).
  const offlineOf = (fromAt: Date, toAt: Date, horizonDays: number) => offlineLtvOrders(workspaceId, fromAt, toAt, horizonDays, (c, at) => fx.factor(c, at));

  const fromAt = new Date(`${range.from}T00:00:00Z`);
  const toAt = new Date(Date.parse(`${range.to}T00:00:00Z`) + DAY);
  const [inRange, cohortOrders, spendRows, campaigns, offlineInRange, offlineCohorts] = await Promise.all([
    ordersOf(fromAt, toAt, 181),
    ordersOf(cohortStart, new Date(now.getTime() + DAY), COHORT_MONTHS * 31),
    prisma.metricDaily.findMany({
      where: { level: "CAMPAIGN", adAccountId: { in: accounts.filter((a) => a.platform !== "SHOPIFY").map((a) => a.id) }, date: { gte: fromAt, lte: new Date(`${range.to}T00:00:00Z`) } },
      select: { campaignId: true, adAccountId: true, platform: true, date: true, spend: true },
    }),
    prisma.campaign.findMany({ where: { adAccount: { workspaceId } }, select: { id: true, name: true } }),
    offlineOf(fromAt, toAt, 181),
    offlineOf(cohortStart, new Date(now.getTime() + DAY), COHORT_MONTHS * 31),
  ]);

  const spend: LtvSpend[] = spendRows.map((m) => ({ campaignId: m.campaignId, platform: m.platform, spend: num(m.spend) * fx.accountFactor(m.adAccountId, m.date) }));
  const result = computeLtv({
    orders: [...inRange.all.filter((o) => o.customerKey).map(toLtv), ...offlineInRange.all],
    spend,
    campaignNames: new Map(campaigns.map((c) => [c.id, c.name])),
    platformName: (p) => PLATFORM_INFO[p].name,
    from: range.from,
    to: range.to,
    now,
  });
  const attributionCounts: Record<AttributedBy | "none", number> = { utm: 0, click_id: 0, discount_code: 0, site_identity: 0, none: 0 };
  for (const o of inRange.firsts) attributionCounts[(o.attributedBy as AttributedBy | null) ?? "none"]++;

  return {
    from: range.from,
    to: range.to,
    currency: ws.currency,
    fxConversion: fx.info.conversion,
    stores,
    orders: (storeIds.length ? await prisma.shopifyOrder.count({ where: { ...realOrder, orderedAt: { gte: fromAt, lt: toAt } } }) : 0) + (await prisma.offlineSale.count({ where: { workspaceId, orderedAt: { gte: fromAt, lt: toAt } } })),
    ...result,
    attribution: attributionCounts,
    cohorts: computeCohorts([...cohortOrders.all.filter((o) => o.customerKey).map(toLtv), ...offlineCohorts.all], now),
  };
}
