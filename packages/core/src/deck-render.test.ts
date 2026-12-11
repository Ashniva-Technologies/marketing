import { createRequire } from "node:module";
import type { DeckData } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { templateReason } from "./change-log";
import { deckHeadings, renderDeckPdf, renderDeckPptx } from "./deck-render";

// pptxgenjs's own zip library, to read the slides back.
const JSZip = createRequire(createRequire(import.meta.url).resolve("pptxgenjs"))("jszip") as { loadAsync(b: Buffer): Promise<{ files: Record<string, { async(t: "string"): Promise<string> }> }> };

const fv = (value: number | null, display: string, previous: number | null = null, changePct: number | null = null) => ({ value, previous, changePct, display, previousDisplay: previous == null ? null : String(previous) });

function deck(over: Partial<DeckData> = {}): DeckData {
  return {
    kind: "monthly",
    title: "Acme: November 2026 monthly review",
    language: "en",
    agency: { name: "Bright Agency", color: "#112233", logoUrl: null },
    facts: {
      workspace: "Acme",
      agency: "Bright Agency",
      currency: "INR",
      period: { from: "2026-11-01", to: "2026-11-30", days: 30, label: "November 2026" },
      previousPeriod: { from: "2026-10-02", to: "2026-10-31" },
      metrics: {
        spend: fv(42000, "₹42,000.00", 38000, 11),
        leads: fv(60, "60", 50, 20),
        qualifiedLeads: fv(20, "20"),
        conversions: fv(30, "30"),
        revenue: fv(0, "₹0.00"),
        costPerLead: fv(700, "₹700.00", 760, -8),
        roas: fv(null, "—"),
      },
      goals: { month: "2026-11", currency: "INR", daysElapsed: 30, daysInMonth: 30, items: [{ key: "leads", label: "Leads", target: 80, actual: 60, targetDisplay: "80", actualDisplay: "60", pct: 75, onTrack: false }] },
      pacing: null,
      topCampaigns: [],
      bottomCampaigns: [],
      changes: [],
      campaignsRunning: 2,
      website: null,
    },
    daily: Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, "0")}`, spend: 1400, leads: i % 3 })),
    channels: [
      { platform: "META", name: "Meta Ads", spend: 30000, spendDisplay: "₹30,000.00", conversions: 20, revenue: 0, sharePct: 71 },
      { platform: "GOOGLE", name: "Google Ads", spend: 12000, spendDisplay: "₹12,000.00", conversions: 10, revenue: 0, sharePct: 29 },
    ],
    campaigns: [{ name: "Diwali Sale", platform: "META", spendDisplay: "₹30,000.00", results: 45, costPerResult: "₹666.67", roas: null }],
    creatives: [{ name: "Ad 1", campaign: "Diwali Sale", platform: "META", headline: "Big Diwali offer", thumbnailUrl: null, spendDisplay: "₹9,000.00", results: 14, ctrPct: 1.8, costPerResult: "₹642.86" }],
    changes: [{ day: "2026-11-12", title: "Paused Old Promo", reason: "It spent ₹4,000.00 in the week before without results, so we paused it." }],
    narrative: { happened: "We spent ₹42,000.00 and got 60 leads.", why: "Diwali Sale did best.", next: "We will move budget to Diwali Sale.", source: "TEMPLATE", fallbackReason: null },
    generatedAt: "2026-12-01T05:00:00.000Z",
    ...over,
  };
}

describe("renderDeckPptx", () => {
  it("makes a PowerPoint with a cover, KPIs, native charts, the change log and the narrative", async () => {
    const buf = await renderDeckPptx(deck());
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const zip = await JSZip.loadAsync(buf);
    const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slides).toHaveLength(8);
    const text = (await Promise.all(slides.map((f) => zip.files[f]!.async("string")))).join("\n");
    for (const s of ["Acme: November 2026 monthly review", "Bright Agency", "₹42,000.00", "11% vs before", "Results at a glance", "What we changed", "Paused Old Promo", "without results, so we paused it", "What we&apos;ll do next", "Big Diwali offer", "Diwali Sale"]) {
      expect(text).toContain(s);
    }
    // Spend, leads and channels are real charts the client can edit.
    expect(Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)).length).toBe(3);
  });

  it("skips the trend, channels and ads slides when there is no data, and says nothing changed", async () => {
    const zip = await JSZip.loadAsync(await renderDeckPptx(deck({ daily: [], channels: [], campaigns: [], creatives: [], changes: [] })));
    const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slides).toHaveLength(5);
    const text = (await Promise.all(slides.map((f) => zip.files[f]!.async("string")))).join("\n");
    expect(text).toContain("No changes were logged in this period.");
  });
});

describe("renderDeckPdf", () => {
  it("makes a 16:9 PDF with one page per slide (Hindi text included)", async () => {
    const pdf = await renderDeckPdf(deck({ language: "hi", narrative: { happened: "हमने ₹42,000.00 खर्च किए.", why: "", next: "हम बजट बढ़ाएँगे.", source: "AI", fallbackReason: null } }));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(7);
    expect(pdf.toString("latin1")).toContain("/MediaBox [0 0 960 540]");
  });
});

describe("deck headings and template reasons", () => {
  it("are in the deck's language", () => {
    expect(deckHeadings("hinglish").changes).toBe("Humne kya badla");
    expect(deckHeadings("hi").next).toBe("आगे क्या करेंगे");
  });

  it("only use numbers from the facts", () => {
    const facts = { change: "Paused Old Promo", day: "2026-11-12", currency: "INR", before: { days: 7, spend: "₹4,000.00", results: 0, costPerResult: null }, after: null, campaign: "Old Promo" };
    expect(templateReason("pause", facts)).toBe("It spent ₹4,000.00 in the week before without results, so we paused it.");
    expect(templateReason("budget", { ...facts, before: { days: 7, spend: "₹4,000.00", results: 8, costPerResult: "₹500.00" } })).toBe("In the week before, it brought 8 results at ₹500.00 each, so we moved budget to match.");
    expect(templateReason("launch", facts)).toBe("We launched it to reach more of the right people.");
  });
});
