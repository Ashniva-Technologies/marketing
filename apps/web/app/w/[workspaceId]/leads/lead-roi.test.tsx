import type { LeadRoiResponse, LeadRoiRow } from "@ashniva/shared";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { LeadRoi } from "./lead-roi";

let data: LeadRoiResponse;
vi.mock("@/lib/queries", async (original) => ({ ...(await original<object>()), useLeadRoi: () => ({ data, isError: false, refetch: vi.fn() }) }));

const row = (o: Partial<LeadRoiRow>): LeadRoiRow => ({ campaignId: "c", name: "Nurse Pune", platform: "GOOGLE", spend: 2000, leads: 1, qualified: 1, won: 1, revenue: 5500, grossCollections: 7700, refunded: 2200, bookedRevenue: 0, refundRatePct: 28.57, wonWithoutValue: 0, costPerLead: 2000, costPerQualified: 2000, costPerWon: 2000, roas: 2.75, profit: null, ...o });
const report = (o: Partial<LeadRoiRow>): LeadRoiResponse =>
  ({ from: "2026-12-01", to: "2026-12-24", currency: "INR", fx: { conversion: "none" }, marginPct: null, breakEvenRoas: null, totals: row(o), byCampaign: [row(o)], byPlatform: [], wonWithoutValue: 0, received: 0, revenueBasis: "net", leadsBasis: "all" }) as unknown as LeadRoiResponse;

it("calls revenue Net collections, with the refunds and the refund rate, when all of it is collected money", () => {
  data = report({});
  render(<LeadRoi workspaceId="w" platform={null as never} />);
  expect(screen.getAllByText("Net collections").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Net Collection ROAS").length).toBeGreaterThan(0);
  expect(screen.getByText("28.57% refund rate")).toBeInTheDocument();
});

it("says which part is only booked when some won leads have no billing data", () => {
  data = report({ revenue: 8500, bookedRevenue: 3000 });
  render(<LeadRoi workspaceId="w" platform={null as never} />);
  expect(screen.getByText("Net collections and bookings")).toBeInTheDocument();
  expect(screen.getByText(/₹5,500 collected, ₹3,000 booked/)).toBeInTheDocument();
  expect(screen.queryByText("Net Collection ROAS")).toBeNull();
});
