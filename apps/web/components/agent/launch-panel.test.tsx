import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => import("@/test-utils/next-link"));

import { renderWithProviders } from "@/test-utils";
import { LaunchPanel } from "./launch-panel";
import { makeReview } from "./test-fixtures";

const props = { workspaceId: "ws_1", canEdit: true, onLaunch: vi.fn() };

describe("LaunchPanel", () => {
  it("before launch: safety checklist and launches only the drafts that are ready", async () => {
    const onLaunch = vi.fn();
    const { user } = renderWithProviders(<LaunchPanel review={makeReview()} results={null} status="REVIEW" {...props} onLaunch={onLaunch} />, { noWorkspace: true });
    expect(screen.getByText(/Kuch drafts mein zaroori issue hai/)).toBeInTheDocument();
    expect(screen.getByText(/Sab paused banega/)).toBeInTheDocument();
    expect(screen.getByText(/Sirf Meta jayega/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Paused mein launch karo/ }));
    expect(onLaunch).toHaveBeenCalledWith(["d_meta"]);
  });

  it("launches everything when nothing is blocked, and is disabled when all are blocked", async () => {
    const onLaunch = vi.fn();
    const review = makeReview();
    review.drafts[1]!.issues = [];
    const { user, unmount } = renderWithProviders(<LaunchPanel review={review} results={null} status="REVIEW" {...props} onLaunch={onLaunch} />, { noWorkspace: true });
    expect(screen.getByText("Validation pass")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Paused mein launch karo/ }));
    expect(onLaunch).toHaveBeenCalledWith(undefined);
    unmount();

    const blocked = makeReview();
    blocked.drafts[0]!.issues = [{ level: "error", message: "Image missing" }];
    renderWithProviders(<LaunchPanel review={blocked} results={null} status="REVIEW" {...props} />, { noWorkspace: true });
    expect(screen.getByRole("button", { name: /Paused mein launch karo/ })).toBeDisabled();
  });

  it("shows per-platform results, builder links, confetti and a retry for failures", async () => {
    const onLaunch = vi.fn();
    const { user } = renderWithProviders(
      <LaunchPanel
        review={makeReview()}
        status="DONE"
        results={[
          { platform: "META", draftId: "d_meta", ok: true, paused: true, message: "", campaignIds: ["c1"] },
          { platform: "GOOGLE", draftId: "d_google", ok: false, paused: true, message: "Payment method missing", campaignIds: [] },
        ]}
        {...props}
        onLaunch={onLaunch}
      />,
      { noWorkspace: true },
    );
    expect(screen.getByRole("heading", { name: "Ho gaya!" })).toBeInTheDocument();
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.getByText("Payment method missing")).toBeInTheDocument();
    expect(screen.getByTestId("confetti")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /Builder mein kholo/ });
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/w/ws_1/campaigns/new?draft=d_meta", "/w/ws_1/campaigns/new?draft=d_google"]);
    await user.click(screen.getByRole("button", { name: /Dobara try karo/ }));
    expect(onLaunch).toHaveBeenCalledWith(["d_google"]);
  });

  it("no launch button without permission; a status line while launching", () => {
    const { unmount } = renderWithProviders(<LaunchPanel review={makeReview()} results={null} status="REVIEW" {...props} canEdit={false} />, { noWorkspace: true });
    expect(screen.queryByRole("button", { name: /Paused mein launch karo/ })).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<LaunchPanel review={makeReview()} results={null} status="LAUNCHING" {...props} />, { noWorkspace: true });
    expect(screen.getByRole("status")).toHaveTextContent(/Platforms par bana rahi hoon/);
  });
});
