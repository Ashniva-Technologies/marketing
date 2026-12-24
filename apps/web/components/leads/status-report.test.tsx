import type { LeadStatusReport } from "@ashniva/shared";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusReportPanel } from "./status-report";

const report = (over: Partial<LeadStatusReport> = {}): LeadStatusReport => ({
  funnel: { leads: 10, genuine: 7, qualified: 4, forwarded: 3, booked: 2, netBooked: 1, cancelledAfterBooking: 1, deployed: 1, paid: 1 },
  lost: { total: 5, noReason: 1 },
  lostByArea: [{ area: "OPERATIONS", label: "Operations", count: 3 }, { area: "SALES", label: "Sales", count: 1 }],
  lostByReason: [{ reason: "NO_SUITABLE_PROFILE", label: "No suitable profile available", area: "OPERATIONS", count: 3 }],
  timeInStage: { hoursToQualify: 5.5, hoursToForward: 60, daysToBooking: 2, daysToDeploy: null, daysToPaid: null },
  opsAlerts: 2,
  bookingValue: 20000,
  paidAmount: 20000,
  ...over,
});

describe("StatusReportPanel", () => {
  it("shows the funnel with net bookings and the lost leads by area", () => {
    render(<StatusReportPanel report={report()} currency="INR" />);
    const panel = screen.getByTestId("status-report");
    expect(within(panel).getByText("Genuine leads").parentElement).toHaveTextContent("7");
    expect(within(panel).getByText("Genuine leads").parentElement).toHaveTextContent("70%");
    expect(within(panel).getByText(/Net bookings/).parentElement).toHaveTextContent("1");
    expect(within(panel).getByText("Operations")).toBeInTheDocument();
    expect(within(panel).getByText(/1 lost without a reason/)).toBeInTheDocument();
    expect(within(panel).getByText("2.5 days")).toBeInTheDocument();
  });

  it("says so when nothing was lost", () => {
    render(<StatusReportPanel report={report({ lostByArea: [], lostByReason: [], lost: { total: 0, noReason: 0 } })} currency="INR" />);
    expect(screen.getByText("No lost leads in this range.")).toBeInTheDocument();
  });
});
