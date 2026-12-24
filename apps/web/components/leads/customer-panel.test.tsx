import type { LeadDTO, RelatedLeadDTO } from "@ashniva/shared";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CustomerPanel } from "./customer-panel";

let others: RelatedLeadDTO[] = [];
vi.mock("@/lib/queries", () => ({ useRelatedLeads: () => ({ data: { leads: others } }) }));

const lead = (over: Partial<LeadDTO> = {}) => ({ id: "l2", status: "NEW", ...over }) as LeadDTO;

describe("CustomerPanel", () => {
  it("shows nothing for a lead with no references and no other enquiries", () => {
    others = [];
    const { container } = render(<CustomerPanel workspaceId="w" lead={lead()} timezone="Asia/Kolkata" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists the CRM's references and the customer's earlier enquiry", () => {
    others = [{ id: "l1", leadNo: "CH00000001", name: "Asha", status: "WON", salesStatus: "FORWARDED_TO_OPS", opsStatus: "BOOKING_CONFIRMED", createdTime: "2026-10-01T10:00:00Z", source: "web", isPrevious: true }];
    render(<CustomerPanel workspaceId="w" lead={lead({ leadNo: "CH00000009", customerId: "CU0001", customerType: "EXISTING", deploymentIds: ["DP1", "DP2"] })} timezone="Asia/Kolkata" />);
    expect(screen.getByText("CU0001")).toBeInTheDocument();
    expect(screen.getByText("DP1, DP2")).toBeInTheDocument();
    expect(screen.getByText("Existing")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CH00000001" })).toHaveAttribute("href", "/w/w/leads?lead=l1");
    expect(screen.getByText("Booking Confirmed")).toBeInTheDocument();
    expect(screen.getByText("came before this one")).toBeInTheDocument();
  });
});
