import type { LeadDTO } from "@ashniva/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FineStatusBadges, StatusModelPanel } from "./status-model";

vi.mock("@/lib/queries", () => ({ useLeadHistory: () => ({ isLoading: false, data: { events: [] } }) }));

const lead = (over: Partial<LeadDTO> = {}): LeadDTO =>
  ({ id: "l1", name: "Asha Verma", email: null, phone: null, status: "CONTACTED", salesStatus: "CONTACTED", currency: "INR", fields: {}, ...over }) as LeadDTO;

function panel(l: LeadDTO, canManage = true) {
  const onUpdate = vi.fn();
  render(<StatusModelPanel lead={l} canManage={canManage} saving={false} timezone="Asia/Kolkata" onUpdate={onUpdate} />);
  return onUpdate;
}

describe("StatusModelPanel", () => {
  it("lists the 12 sales statuses and sends the chosen one", async () => {
    const onUpdate = panel(lead());
    const select = screen.getByLabelText("Sales status");
    expect(within(select).getAllByRole("option")).toHaveLength(12);
    await userEvent.selectOptions(select, "Qualified Lead");
    expect(onUpdate).toHaveBeenCalledWith({ salesStatus: "QUALIFIED_LEAD" });
  });

  it("Forward to Operations is one button on the same lead; the operation select appears after", async () => {
    const onUpdate = panel(lead({ status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD" }));
    await userEvent.click(screen.getByRole("button", { name: /Forward to Operations/ }));
    expect(onUpdate).toHaveBeenCalledWith({ salesStatus: "FORWARDED_TO_OPS" });
  });

  it("shows the 15 operation statuses once forwarded, and the service and payment fields only for a booking", async () => {
    panel(lead({ status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_SHARED" }));
    expect(within(screen.getByLabelText("Operation status")).getAllByRole("option")).toHaveLength(15);
    expect(screen.queryByLabelText("Service status")).not.toBeInTheDocument();
  });

  it("opens the lost reason dialog on Closed Lost and sends the reason with it", async () => {
    const onUpdate = panel(lead());
    await userEvent.selectOptions(screen.getByLabelText("Sales status"), "Closed Lost");
    expect(onUpdate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByLabelText("Customer chose competitor"));
    await userEvent.click(screen.getByRole("button", { name: "Close as lost" }));
    expect(onUpdate).toHaveBeenCalledWith({ salesStatus: "CLOSED_LOST", lostReason: "CHOSE_COMPETITOR", lostRemarks: null }, expect.any(Function));
  });

  it("a booked lead shows service and payment, and Discontinued does not touch the stage badge", async () => {
    const onUpdate = panel(lead({ status: "WON", salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED", bookingConfirmedAt: "2026-12-10T00:00:00Z" }));
    await userEvent.selectOptions(screen.getByLabelText("Service status"), "Discontinued");
    expect(onUpdate).toHaveBeenCalledWith({ serviceStatus: "DISCONTINUED" });
    expect(screen.getAllByText("Won").length).toBeGreaterThan(0);
    expect(screen.getByText("Booking confirmed")).toBeInTheDocument();
  });

  it("shows the CRM's money after refunds, and nothing when the CRM reports none", () => {
    panel(lead({ status: "WON", paidAmount: 7700, refundedAmount: 2200, refundPending: 0, netCollections: 5500 }));
    const box = screen.getByTestId("lead-billing");
    expect(within(box).getByText("Net collections").nextSibling).toHaveTextContent("₹5,500");
    expect(within(box).getByText("Refunds processed").nextSibling).toHaveTextContent("₹2,200");
    document.body.innerHTML = "";
    panel(lead({ status: "WON" }));
    expect(screen.queryByTestId("lead-billing")).toBeNull();
  });

  it("a lead lost without a reason waits for one: Add reason saves it", async () => {
    const onUpdate = panel(lead({ status: "LOST", salesStatus: "CLOSED_LOST", lostReasonMissing: true, lostArea: "UNKNOWN" }));
    expect(screen.getByText("No reason recorded")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add reason" }));
    await userEvent.click(screen.getByLabelText("Price too high"));
    await userEvent.click(screen.getByRole("button", { name: "Save reason" }));
    expect(onUpdate).toHaveBeenCalledWith({ lostReason: "PRICE_TOO_HIGH", lostRemarks: null }, expect.any(Function));
  });

  it("people who cannot manage leads cannot change anything", () => {
    panel(lead({ status: "QUALIFIED", salesStatus: "QUALIFIED_LEAD" }), false);
    expect(screen.getByLabelText("Sales status")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Forward/ })).not.toBeInTheDocument();
  });
});

describe("FineStatusBadges", () => {
  it("shows the sales status, the operation status and an alert for Profile Unavailable", () => {
    render(<FineStatusBadges lead={lead({ status: "QUALIFIED", salesStatus: "FORWARDED_TO_OPS", opsStatus: "PROFILE_UNAVAILABLE" })} />);
    expect(screen.getByText("Forwarded to Operations")).toBeInTheDocument();
    expect(screen.getByText("Profile Unavailable")).toBeInTheDocument();
  });
  it("shows Needs lost reason for a lead closed without one", () => {
    render(<FineStatusBadges lead={lead({ status: "LOST", salesStatus: "CLOSED_LOST", lostReasonMissing: true })} />);
    expect(screen.getByText("Needs lost reason")).toBeInTheDocument();
  });
});
