import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SpeedToLead } from "./lead-automation";

const speed = vi.hoisted(() => ({ overall: { id: null, name: "All leads", leads: 0, contacted: 0, medianMinutes: null, withinSla: null } }));
const roi = vi.hoisted(() => ({ currency: "INR", received: 20000, totals: { revenue: 45000 } }));
vi.mock("@/lib/lead-automation-queries", () => ({
  useLeadSpeed: () => ({ isError: false, data: { slaMinutes: 5, overall: speed.overall, byMember: [], byCampaign: [], waiting: [] } }),
  useLeadActions: vi.fn(),
  useLeadRouting: vi.fn(),
}));
vi.mock("@/lib/queries", () => ({ useLeadRoi: () => ({ data: roi }) }));

describe("SpeedToLead money counters", () => {
  // Old CRM leads are never timed, so there are no speed rows, only money.
  it("shows revenue and received even when no lead was timed", () => {
    render(<SpeedToLead workspaceId="w" />);
    expect(screen.getByText("Revenue (won leads)").nextSibling).toHaveTextContent("45,000");
    expect(screen.getByText("Received").nextSibling).toHaveTextContent("20,000");
  });

  it("stays hidden with no timed leads and no money", () => {
    roi.received = 0;
    roi.totals.revenue = 0;
    const { container } = render(<SpeedToLead workspaceId="w" />);
    expect(container).toBeEmptyDOMElement();
  });
});
