import { expect, type APIRequestContext, type Browser, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { SEED_FILE, WEB_URL } from "./env";

export const seed = () => JSON.parse(readFileSync(SEED_FILE, "utf8")) as { email: string; password: string; workspaceId: string };
export const base = () => `/api/workspaces/${seed().workspaceId}`;

/** A signed-out browser: cookies and storage empty, like a stranger opening a shared link. */
export const freshContext = (browser: Browser, opts: { viewport?: { width: number; height: number } } = {}): Promise<BrowserContext> =>
  browser.newContext({ baseURL: WEB_URL, storageState: { cookies: [], origins: [] }, ...opts });

const widget = (id: string, type: string, title: string, x: number, y: number, w: number, h: number, query?: object, display: object = {}) => ({
  id,
  type,
  title,
  layout: { x, y, w, h },
  ...(query ? { query } : {}),
  display,
});

/** A small two-widget dashboard of Meta data: total spend and spend by campaign. */
export const sampleDoc = () => ({
  schemaVersion: 1,
  controls: { date: { preset: "30d", compare: null }, items: [{ id: "platform", kind: "platform", label: "Platform" }] },
  pages: [
    {
      id: "overview",
      title: "Overview",
      widgets: [
        widget("spend", "scorecard", "Spend", 0, 0, 3, 3, { source: "ads", dims: [], metrics: ["spend"], filters: [], compare: false }, { sparkline: false }),
        widget("bycamp", "table", "By campaign", 3, 0, 9, 6, { source: "ads", dims: [{ field: "campaign" }], metrics: ["spend", "clicks"], filters: [], compare: false }, { pageSize: 25 }),
      ],
    },
  ],
});

/** Creates, fills and publishes a dashboard through the API (the UI flow is covered by its own test). */
export async function publishedDashboard(request: APIRequestContext, name: string) {
  const created = await request.post(`${base()}/dashboards`, { data: { name } });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { id } = (await created.json()) as { id: string };
  const saved = await request.put(`${base()}/dashboards/${id}/draft`, { data: { doc: sampleDoc(), revision: 1 } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const pub = await request.post(`${base()}/dashboards/${id}/publish`, { data: {} });
  expect(pub.ok(), await pub.text()).toBeTruthy();
  return id;
}

export async function shareLink(request: APIRequestContext, dashboardId: string, body: object) {
  const res = await request.post(`${base()}/dashboards/${dashboardId}/shares`, { data: { kind: "link", ...body } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as { token: string };
}
