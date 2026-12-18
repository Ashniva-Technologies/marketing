import { describe, expect, it } from "vitest";
import { pacingSeries, assignCampaigns, flightOf, linePacing, mediaPlanLineSchema, mondayOf, normalizeLine, offPace, pacingAlertLine, planTotals, totalPacing, workloadRange, loadLevel } from "./index";

const line = (over: Record<string, unknown> = {}) => mediaPlanLineSchema.parse({ id: "l1", platform: "META", label: "Meta leads", budget: 31000, ...over });

describe("media plan lines", () => {
  it("fills leads from cost per lead and revenue from ROAS (and the other way round)", () => {
    expect(normalizeLine(line({ plannedCpl: 500 }))).toMatchObject({ plannedLeads: 62, plannedCpl: 500 });
    expect(normalizeLine(line({ plannedLeads: 100 }))).toMatchObject({ plannedLeads: 100, plannedCpl: 310 });
    expect(normalizeLine(line({ plannedRoas: 4 }))).toMatchObject({ plannedRevenue: 124000, plannedRoas: 4 });
  });

  it("totals budget, planned leads and blended cost per lead", () => {
    const t = planTotals([normalizeLine(line({ plannedLeads: 62 })), normalizeLine(line({ id: "l2", budget: 19000, plannedLeads: 38 })), line({ id: "l3", budget: 5000 })]);
    expect(t).toEqual({ budget: 55000, plannedLeads: 100, plannedRevenue: null, plannedCpl: 500, plannedRoas: null });
  });

  it("refuses a flight that ends before it starts", () => {
    expect(mediaPlanLineSchema.safeParse({ id: "x", platform: null, label: "x", budget: 1, flightStart: "2026-12-10", flightEnd: "2026-12-01" }).success).toBe(false);
  });

  it("clips the flight to the month", () => {
    expect(flightOf({ flightStart: "2026-11-20", flightEnd: "2026-12-10" }, "2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-10", days: 10 });
    expect(flightOf({ flightStart: null, flightEnd: null }, "2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28", days: 28 });
  });
});

describe("pacing", () => {
  it("is on track at an even pace", () => {
    const p = linePacing(line(), "2026-12", "2026-12-10", { spend: 10000, leads: 20, revenue: 0 }, 15);
    expect(p).toMatchObject({ expectedSpend: 10000, pacePct: 100, status: "on_track", dailyRate: 1000, projectedSpend: 31000, dailyNeeded: 1000 });
    expect(p.flight).toMatchObject({ elapsed: 10, remaining: 21 });
  });

  it("flags under-pacing with the daily budget needed to land on plan", () => {
    const p = linePacing(line({ plannedLeads: 62 }), "2026-12", "2026-12-10", { spend: 6000, leads: 10, revenue: 0 }, 15);
    expect(p.status).toBe("under");
    expect(p.pacePct).toBe(60);
    expect(p.projectedSpend).toBe(18600);
    expect(p.dailyNeeded).toBe(1190.48);
    expect(p.leadsPacePct).toBe(50);
    expect(p.resultsBehind).toBe(true);
    expect(p.cpl).toBe(600);
    expect(pacingAlertLine(p, (n) => `₹${n}`)).toBe("Meta leads: under-pacing, 60% of the expected spend; leads at 50% of plan; ₹1190.48/day needed to land on ₹31000");
  });

  it("flags over-pacing, waits for two full days and knows when a flight hasn't started or has ended", () => {
    expect(linePacing(line(), "2026-12", "2026-12-10", { spend: 13000, leads: 0, revenue: 0 }, 15).status).toBe("over");
    expect(linePacing(line(), "2026-12", "2026-12-01", { spend: 0, leads: 0, revenue: 0 }, 15).status).toBe("too_early");
    expect(linePacing(line({ flightStart: "2026-12-15" }), "2026-12", "2026-12-10", { spend: 0, leads: 0, revenue: 0 }, 15)).toMatchObject({ status: "not_started", expectedSpend: 0, dailyNeeded: 1823.53 });
    const ended = linePacing(line({ flightEnd: "2026-12-05", budget: 5000 }), "2026-12", "2026-12-10", { spend: 5100, leads: 0, revenue: 0 }, 15);
    expect(ended).toMatchObject({ status: "ended", dailyNeeded: null });
    expect(linePacing(line({ budget: 0 }), "2026-12", "2026-12-10", { spend: 0, leads: 0, revenue: 0 }, 15).status).toBe("no_budget");
  });

  it("totals the plan with each line's own expectation and lists off-pace lines", () => {
    const a = linePacing(line(), "2026-12", "2026-12-10", { spend: 10000, leads: 0, revenue: 0 }, 15);
    const b = linePacing(line({ id: "l2", label: "Google", platform: "GOOGLE", budget: 10000, flightStart: "2026-12-01", flightEnd: "2026-12-10" }), "2026-12", "2026-12-10", { spend: 4000, leads: 0, revenue: 0 }, 15);
    const t = totalPacing([a, b], "2026-12", "2026-12-10", 15);
    expect(t.expectedSpend).toBe(20000);
    expect(t.actual.spend).toBe(14000);
    expect(t.pacePct).toBe(70);
    expect(t.status).toBe("under");
    expect(offPace([a, b]).map((l) => l.id)).toEqual(["l2"]);
  });

  it("gives a platform's unpicked campaigns to its first line without picks", () => {
    const lines = [line({ campaignIds: ["c2"] }), line({ id: "l2" }), line({ id: "l3" }), line({ id: "l4", platform: "GOOGLE" })];
    const { byLine, warnings } = assignCampaigns(lines, [
      { id: "c1", platform: "META" },
      { id: "c2", platform: "META" },
      { id: "g1", platform: "GOOGLE" },
    ]);
    expect(byLine.get("l1")).toEqual(["c2"]);
    expect(byLine.get("l2")).toEqual(["c1"]);
    expect(byLine.get("l3")).toEqual([]);
    expect(byLine.get("l4")).toEqual(["g1"]);
    expect(warnings).toHaveLength(1);
  });
});

describe("workload helpers", () => {
  it("finds the Monday and the range of weeks", () => {
    expect(mondayOf("2026-12-10")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(workloadRange("2026-12-07", 1)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(workloadRange("2026-12-07", 4)).toEqual({ from: "2026-11-16", to: "2026-12-13" });
  });

  it("rates the load from hours, else from tasks", () => {
    expect(loadLevel(120, 0, 0)).toBe("over");
    expect(loadLevel(95, 0, 0)).toBe("busy");
    expect(loadLevel(60, 0, 0)).toBe("healthy");
    expect(loadLevel(0, 0, 0)).toBe("idle");
    expect(loadLevel(null, 5, 3)).toBe("over");
    expect(loadLevel(null, 13, 0)).toBe("busy");
    expect(loadLevel(null, 1, 0)).toBe("light");
  });
});

describe("pacing graph", () => {
  it("plans an even daily pace over the flight and adds up actual spend to the last counted day", () => {
    const spend = new Map([["2026-12-01", 1000], ["2026-12-02", 500], ["2026-12-04", 700]]);
    const s = pacingSeries([line({ budget: 31000 })], "2026-12", "2026-12-04", spend);
    expect(s).toHaveLength(31);
    expect(s[0]).toEqual({ date: "2026-12-01", planned: 1000, actual: 1000 });
    expect(s[3]).toEqual({ date: "2026-12-04", planned: 4000, actual: 2200 });
    expect(s[4]).toEqual({ date: "2026-12-05", planned: 5000, actual: null });
    expect(s[30]!.planned).toBe(31000);
  });

  it("starts a line's plan on its own first day and adds lines together", () => {
    const s = pacingSeries([line({ budget: 10000, flightStart: "2026-12-11", flightEnd: "2026-12-20" }), line({ id: "l2", budget: 3100 })], "2026-12", "2026-12-15", new Map());
    expect(s[9]!.planned).toBe(1000); // 10 Dec: only the second line has started (3100 over 31 days = 100 a day, x 10)
  });
});
