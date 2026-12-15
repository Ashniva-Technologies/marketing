import { STUDIO_SOURCES, type DashboardDoc, type QuerySpec, type StudioSourceKey } from "@ashniva/shared";

type W = DashboardDoc["pages"][number]["widgets"][number];

let n = 0;
export const newId = (p = "w") => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const q = (source: StudioSourceKey, metrics: string[], dims: QuerySpec["dims"] = [], extra: Partial<QuerySpec> = {}): QuerySpec => ({ source, dims, metrics, filters: [], compare: false, ...extra });

const score = (title: string, source: StudioSourceKey, metric: string, x: number, y = 0): W => ({ id: newId(), type: "scorecard", title, layout: { x, y, w: 3, h: 3 }, query: q(source, [metric], [], { compare: true }), display: { sparkline: false } });

export interface Template {
  key: string;
  name: string;
  description: string;
  /** Sources it needs; widgets of an unavailable source are left out */
  sources: StudioSourceKey[];
  build: () => DashboardDoc["pages"];
}

const doc = (pages: DashboardDoc["pages"]) => pages;

export const TEMPLATES: Template[] = [
  {
    key: "blank",
    name: "Blank",
    description: "Start empty and add what you need.",
    sources: [],
    build: () => doc([{ id: "overview", title: "Overview", widgets: [] }]),
  },
  {
    key: "ads",
    name: "Ads performance",
    description: "Spend, clicks, conversions and ROAS by day, platform and campaign.",
    sources: ["ads"],
    build: () =>
      doc([
        {
          id: "overview",
          title: "Overview",
          widgets: [
            score("Spend", "ads", "spend", 0),
            score("Clicks", "ads", "clicks", 3),
            score("Conversions", "ads", "conversions", 6),
            score("ROAS", "ads", "roas", 9),
            { id: newId(), type: "timeseries", title: "Spend and conversion value", layout: { x: 0, y: 3, w: 8, h: 6 }, query: q("ads", ["spend", "conversionValue"], [{ field: "date" }], { sort: { by: "date", dir: "asc" } }), display: { variant: "area", legend: true } },
            { id: newId(), type: "pie", title: "Spend by platform", layout: { x: 8, y: 3, w: 4, h: 6 }, query: q("ads", ["spend"], [{ field: "platform" }], { limit: 8 }), display: { donut: true } },
            { id: newId(), type: "table", title: "Campaigns", layout: { x: 0, y: 9, w: 12, h: 8 }, query: q("ads", ["spend", "clicks", "conversions", "ctr", "cpa", "roas"], [{ field: "campaign" }], { sort: { by: "spend", dir: "desc" } }), display: { pageSize: 25, density: "comfortable" } },
          ],
        },
      ]),
  },
  {
    key: "lead_roi",
    name: "Lead ROI",
    description: "Cost per lead and true ROAS from won deals, per campaign.",
    sources: ["lead_roi"],
    build: () =>
      doc([
        {
          id: "overview",
          title: "Overview",
          widgets: [
            score("Spend", "lead_roi", "spend", 0),
            score("Leads", "lead_roi", "leads", 3),
            score("Cost per lead", "lead_roi", "cpl", 6),
            score("True ROAS", "lead_roi", "trueRoas", 9),
            { id: newId(), type: "table", title: "Campaigns", layout: { x: 0, y: 3, w: 12, h: 9 }, query: q("lead_roi", ["spend", "leads", "won", "revenue", "cpl", "costPerWon", "trueRoas"], [{ field: "campaign" }], { sort: { by: "spend", dir: "desc" } }), display: { pageSize: 25, density: "comfortable" } },
          ],
        },
      ]),
  },
  {
    key: "leads",
    name: "Lead funnel",
    description: "Leads through contacted, qualified and won, by day and source.",
    sources: ["leads"],
    build: () =>
      doc([
        {
          id: "overview",
          title: "Overview",
          widgets: [
            score("Leads", "leads", "leads", 0),
            score("Qualified", "leads", "qualified", 3),
            score("Won", "leads", "won", 6),
            score("Won value", "leads", "wonValue", 9),
            { id: newId(), type: "timeseries", title: "Leads per day", layout: { x: 0, y: 3, w: 8, h: 6 }, query: q("leads", ["leads"], [{ field: "date" }], { sort: { by: "date", dir: "asc" } }), display: { variant: "area", legend: false } },
            { id: newId(), type: "funnel", title: "Funnel", layout: { x: 8, y: 3, w: 4, h: 6 }, query: q("leads", ["leads", "contacted", "qualified", "won"]), display: {} },
          ],
        },
      ]),
  },
  {
    key: "monthly",
    name: "Client monthly report",
    description: "Spend, leads, cost per lead and won revenue, with notes for the client.",
    sources: ["ads", "lead_roi"],
    build: () =>
      doc([
        {
          id: "overview",
          title: "Summary",
          widgets: [
            { id: newId(), type: "text", title: "This month", layout: { x: 0, y: 0, w: 12, h: 3 }, display: { markdown: "# Highlights\n- Add two or three lines about what changed this month.\n- What worked, and what we do next." } },
            score("Spend", "lead_roi", "spend", 0, 3),
            score("Leads", "lead_roi", "leads", 3, 3),
            score("Cost per lead", "lead_roi", "cpl", 6, 3),
            score("True ROAS", "lead_roi", "trueRoas", 9, 3),
            { id: newId(), type: "bar", title: "Spend by platform", layout: { x: 0, y: 6, w: 6, h: 6 }, query: q("ads", ["spend"], [{ field: "platform" }], { limit: 8 }), display: { orientation: "horizontal", legend: false } },
            { id: newId(), type: "timeseries", title: "Leads per day", layout: { x: 6, y: 6, w: 6, h: 6 }, query: q("leads", ["leads"], [{ field: "date" }], { sort: { by: "date", dir: "asc" } }), display: { variant: "line", legend: false } },
            { id: newId(), type: "table", title: "Campaigns", layout: { x: 0, y: 12, w: 12, h: 8 }, query: q("lead_roi", ["spend", "leads", "won", "revenue", "trueRoas"], [{ field: "campaign" }], { sort: { by: "spend", dir: "desc" } }), display: { pageSize: 25, density: "comfortable" } },
          ],
        },
      ]),
  },
];

/** Drops widgets whose source isn't usable here, and says how many were skipped. */
export function buildFromTemplate(t: Template, available: Set<StudioSourceKey>): { pages: DashboardDoc["pages"]; skipped: number } {
  let skipped = 0;
  const pages = t.build().map((p) => ({
    ...p,
    widgets: p.widgets.filter((w) => {
      if (!("query" in w) || !w.query || available.has(w.query.source)) return true;
      skipped++;
      return false;
    }),
  }));
  return { pages, skipped };
}

export const sourceLabel = (s: StudioSourceKey) => STUDIO_SOURCES[s].label;
