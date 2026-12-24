import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => import("@/test-utils/next-link"));

import { renderWithProviders } from "@/test-utils";
import { draftBlocked, ReviewBoard } from "./review-board";
import { makeReview } from "./test-fixtures";

const props = { workspaceId: "ws_1", brand: "Acme", canEdit: true, active: true, onRegenerate: vi.fn() };

describe("ReviewBoard", () => {
  it("renders the Campaign → ad set → ads tree with why notes", () => {
    renderWithProviders(<ReviewBoard review={makeReview()} {...props} />, { noWorkspace: true });
    expect(screen.getByText(/2 campaigns, 2 ad sets\/groups and 3 ads/)).toBeInTheDocument();
    const meta = screen.getByRole("region", { name: /Meta: Diwali Leads – Jaipur/ });
    expect(within(meta).getByText("Ad set: Jaipur · 25–45")).toBeInTheDocument();
    expect(within(meta).getByText("Two separate cities so each CPL is visible")).toBeInTheDocument();
    expect(within(meta).getByText("Jaipur has had the cheapest leads so far")).toBeInTheDocument();
    expect(within(meta).getByText("All checks passed")).toBeInTheDocument();
    const google = screen.getByRole("region", { name: /Google: Diwali Search/ });
    expect(within(google).getByText("Ad group: Diwali offer")).toBeInTheDocument();
  });

  it("lists issues with a link to fix the draft in the builder", () => {
    renderWithProviders(<ReviewBoard review={makeReview()} {...props} />, { noWorkspace: true });
    const issues = screen.getByRole("list", { name: "Google issues" });
    expect(within(issues).getByText("Final URL is missing")).toBeInTheDocument();
    expect(within(issues).getByRole("link", { name: "Fix in the builder" })).toHaveAttribute("href", "/w/ws_1/campaigns/new?draft=d_google");
  });

  it("previews the picked ad and rewrites one ad", async () => {
    const onRegenerate = vi.fn();
    const { user } = renderWithProviders(<ReviewBoard review={makeReview()} {...props} onRegenerate={onRegenerate} />, { noWorkspace: true });
    const preview = screen.getByRole("complementary", { name: "Ad preview" });
    expect(within(preview).getAllByText(/Fill in the form and we will call you/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: /^Bring home happiness/, pressed: false }));
    expect(within(screen.getByRole("complementary", { name: "Ad preview" })).getAllByText(/Only in Jaipur/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Rewrite one ad: Bring home happiness" }));
    expect(onRegenerate).toHaveBeenCalledWith({ draftId: "d_meta", adGroupKey: "g1", adKey: "a2" });
  });

  it("hides rewrite buttons when read-only and shows client approval status", () => {
    const review = makeReview();
    review.drafts[0]!.approval = { status: "PENDING", approvalId: "ap_1" };
    renderWithProviders(<ReviewBoard review={review} {...props} canEdit={false} />, { noWorkspace: true });
    expect(screen.queryByRole("button", { name: /Rewrite one ad/ })).not.toBeInTheDocument();
    expect(screen.getByText("Client approval pending")).toBeInTheDocument();
  });

  it("draftBlocked: errors or a pending approval block launch", () => {
    const [meta, google] = makeReview().drafts;
    expect(draftBlocked(meta!)).toBe(false);
    expect(draftBlocked(google!)).toBe(true);
    expect(draftBlocked({ ...meta!, approval: { status: "PENDING", approvalId: "a" } })).toBe(true);
    expect(draftBlocked({ ...meta!, issues: [{ level: "warning", message: "x" }] })).toBe(false);
  });
});
