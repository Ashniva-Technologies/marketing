import { describe, expect, it } from "vitest";
import {
  BUILTIN_PLAYBOOKS,
  allVariables,
  budgetsToShares,
  fillPlaceholders,
  isBuilderDraft,
  landingContentSchema,
  nextFreeName,
  nextFreeSlug,
  placeholdersIn,
  playbookContentSchema,
  playbookItems,
  playbookRuleInput,
  resolveVariables,
  slugify,
  toPlaceholders,
  withoutItems,
} from "./index";

describe("placeholders", () => {
  it("fills text, keeps numbers as numbers when a string is just one placeholder, and works out shares", () => {
    const { value, missing } = fillPlaceholders(
      { title: "{{client_name}} in {{city}}", budget: "{{monthly_budget*0.4}}", daily: "{{daily_budget}}", per: "{{monthly_budget/4}}", nested: [{ t: "Hi {{ client_name }}" }], n: 5 },
      { client_name: "Sharma Sweets", city: "Pune", monthly_budget: 30000, daily_budget: 1000 },
    );
    expect(value).toEqual({ title: "Sharma Sweets in Pune", budget: 12000, daily: 1000, per: 7500, nested: [{ t: "Hi Sharma Sweets" }], n: 5 });
    expect(missing).toEqual([]);
  });

  it("leaves unknown placeholders and lists them, but never the lead's {{name}} of instant replies", () => {
    const { value, missing } = fillPlaceholders({ a: "Hi {{name}}, {{offer}} at {{client_name}}" }, { client_name: "X" });
    expect(value.a).toBe("Hi {{name}}, {{offer}} at X");
    expect(missing).toEqual(["offer"]);
    expect(placeholdersIn({ a: "{{name}} {{city}} {{monthly_budget*0.5}}" })).toEqual(["city", "monthly_budget"]);
  });

  it("turns the source client's words into placeholders, longest first, ignoring very short ones", () => {
    const out = toPlaceholders({ h: "Sharma Sweets Pune — best in Pune", url: "https://sharma.in/offer" }, [
      { key: "client_name", value: "Sharma Sweets" },
      { key: "city", value: "Pune" },
      { key: "website_url", value: "https://sharma.in" },
      { key: "landing_url", value: "ab" },
    ]);
    expect(out).toEqual({ h: "{{client_name}} {{city}} — best in {{city}}", url: "{{website_url}}/offer" });
  });

  it("makes draft budgets a share of the monthly budget (not budget types)", () => {
    const out = budgetsToShares({ campaign: { budget: 500, budgetType: "DAILY" }, adGroups: [{ values: { budget: 1000, bid: 20 } }] }, 30000);
    expect(out).toEqual({ campaign: { budget: "{{monthly_budget*0.016666667}}", budgetType: "DAILY" }, adGroups: [{ values: { budget: "{{monthly_budget*0.033333333}}", bid: 20 } }] });
    expect(fillPlaceholders(out, { monthly_budget: 60000 }).value.adGroups[0]!.values.budget).toBe(2000);
    expect(budgetsToShares({ budget: 500 }, null)).toEqual({ budget: 500 });
  });
});

describe("variables", () => {
  it("checks required, numbers and urls, uses defaults and adds daily_budget", () => {
    const vars = allVariables([{ key: "service", label: "Main service", type: "text", required: true, defaultValue: null, help: null }]);
    const bad = resolveVariables(vars, { client_name: "", monthly_budget: "abc", website_url: "sharma.in" });
    expect(Object.keys(bad.errors).sort()).toEqual(["client_name", "monthly_budget", "service", "website_url"]);
    const ok = resolveVariables(vars, { client_name: "Sharma", monthly_budget: "30,000", website_url: "https://sharma.in", service: "Sweets" });
    expect(ok.errors).toEqual({});
    expect(ok.values).toMatchObject({ client_name: "Sharma", monthly_budget: 30000, daily_budget: 1000, website_url: "https://sharma.in", service: "Sweets" });
  });

  it("lets a playbook relabel a built-in variable without losing it", () => {
    const vars = allVariables([{ key: "city", label: "Town", type: "text", required: true, defaultValue: "Pune", help: null }]);
    const city = vars.find((v) => v.key === "city")!;
    expect(city).toMatchObject({ label: "Town", required: true, defaultValue: "Pune" });
    expect(vars.filter((v) => v.key === "city")).toHaveLength(1);
  });
});

describe("built-in playbooks", () => {
  it("are valid content whose drafts, rules and pages still check out once filled", () => {
    for (const b of BUILTIN_PLAYBOOKS) {
      const content = playbookContentSchema.parse(b.content());
      expect(playbookItems(content).length).toBeGreaterThan(3);
      const { values } = resolveVariables(allVariables(b.variables), { client_name: "Acme", city: "Pune", monthly_budget: 60000, service: "AC repair", store_name: "Acme" });
      const { value, missing } = fillPlaceholders(content, values);
      expect(missing).toEqual([]);
      for (const d of value.drafts) {
        expect(isBuilderDraft({ ...d.payload, adAccountId: "acc" })).toBe(true);
        expect(JSON.stringify(d.payload)).not.toContain("{{");
      }
      for (const r of value.rules) expect(playbookRuleInput(r.rule, r.name).ok).toBe(true);
      for (const p of value.landingPages) expect(landingContentSchema.safeParse(p.content).success).toBe(true);
    }
  });

  it("puts 40% and 60% of the daily budget on the local lead gen drafts", () => {
    const b = BUILTIN_PLAYBOOKS[0]!;
    const { value } = fillPlaceholders(b.content(), { client_name: "A", city: "B", service: "C", monthly_budget: 30000, daily_budget: 1000 });
    const budgets = value.drafts.map((d) => JSON.stringify(d.payload).match(/"budget":(\d+)/)?.[1]);
    expect(budgets).toEqual(["400", "600"]);
  });
});

describe("items, rules and names", () => {
  it("lists and removes items by key", () => {
    const c = playbookContentSchema.parse(BUILTIN_PLAYBOOKS[0]!.content());
    const keys = playbookItems(c).map((i) => i.key);
    expect(keys).toContain("routing:settings");
    const less = withoutItems(c, ["draft:d1", "routing:settings", "alerts"]);
    expect(less.drafts.map((d) => d.key)).toEqual(["d2"]);
    expect(less.routing).toBeNull();
    expect(less.alerts).toBeNull();
  });

  it("switches rules off, drops picked campaigns and refuses invalid ones", () => {
    const ok = playbookRuleInput({ scope: { platforms: [], campaignIds: ["c1"], minSpend: 100 }, conditions: [{ metric: "cpa", operator: "gt", value: 500 }], actions: [{ type: "PAUSE" }], isActive: true }, "Guard");
    expect(ok.ok && ok.rule.isActive).toBe(false);
    expect(ok.ok && ok.rule.scope.campaignIds).toEqual([]);
    const bad = playbookRuleInput({ scope: {}, conditions: [{ metric: "cpa", operator: "gt", value: "{{max_cpa}}" }], actions: [{ type: "PAUSE" }] }, "Guard");
    expect(bad.ok).toBe(false);
  });

  it("finds free names and addresses", () => {
    const taken = new Set(["Offer", "Offer (2)"]);
    expect(nextFreeName("Offer", (n) => taken.has(n))).toBe("Offer (3)");
    const slugs = new Set(["offer", "offer-2"]);
    expect(nextFreeSlug("offer", (s) => slugs.has(s))).toBe("offer-3");
    expect(slugify("AC Repair in Pune – Sharma's!")).toBe("ac-repair-in-pune-sharmas");
  });
});
