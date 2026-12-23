import { prisma } from "@ashniva/db";
import { connectors } from "./connectors";
import { sharedRedis } from "./queue";
import { getConnectorAuth } from "./tokens";

const TTL_SECONDS = 3 * 3600;

export interface RangeShares {
  searchImpressionShare: number | null;
  contentImpressionShare: number | null;
}

const EMPTY: RangeShares = { searchImpressionShare: null, contentImpressionShare: null };

/**
 * Impression share for a date range, across ad accounts. Google gives it per range and it can't be rebuilt from daily
 * numbers, so each account is asked (and the answer kept a few hours); accounts are averaged by their impressions.
 * Sample accounts and any account that fails count as unknown, so one bad account never breaks the page.
 */
export async function rangeShares(accountIds: string[], range: { from: string; to: string }): Promise<RangeShares> {
  if (accountIds.length === 0) return EMPTY;
  const accounts = await prisma.adAccount.findMany({ where: { id: { in: accountIds } }, include: { connection: true } });
  const redis = sharedRedis();
  const parts = await Promise.all(
    accounts.map(async (a) => {
      if (a.connection.mode !== "LIVE" || a.connection.status !== "ACTIVE") return null;
      const connector = connectors().get(a.connection.platform, a.connection.mode);
      if (!connector.fetchRangeMetrics) return null;
      const key = `ov-live:${a.id}:${range.from}:${range.to}`;
      try {
        const cached = await redis.get(key);
        if (cached) return JSON.parse(cached) as Record<string, number | null>;
        const ref = { externalId: a.externalId, currency: a.currency, timezone: a.timezone, meta: a.meta as Record<string, unknown> | null };
        const got = await connector.fetchRangeMetrics(await getConnectorAuth(a.connection), ref, range);
        await redis.set(key, JSON.stringify(got), "EX", TTL_SECONDS);
        return got;
      } catch (err) {
        console.warn(`[overview] impression share skipped for ${a.id}:`, err instanceof Error ? err.message : err);
        return null;
      }
    }),
  );
  const mean = (key: keyof RangeShares) => {
    let weight = 0;
    let sum = 0;
    for (const p of parts) {
      const v = p?.[key];
      if (v == null) continue;
      const w = p?.impressions ?? 1;
      weight += w;
      sum += v * w;
    }
    return weight > 0 ? sum / weight : null;
  };
  return { searchImpressionShare: mean("searchImpressionShare"), contentImpressionShare: mean("contentImpressionShare") };
}
