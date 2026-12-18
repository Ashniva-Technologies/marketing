import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("next/link", () => import("@/test-utils/next-link"));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { toast } from "sonner";
import { api } from "@/lib/api";
import { navigation } from "@/test-utils/next-navigation";
import { makeMe, renderWithProviders, routeApi } from "@/test-utils";
import AdminPage from "./page";

const org = (id: string, name: string, subscriptionStatus: string, locked: boolean) => ({
  id,
  name,
  slug: id,
  plan: "STARTER",
  subscriptionStatus,
  trialEndsAt: null,
  locked,
  aiTokenBalance: 100,
  owner: { name: "Owner", email: "owner@example.com" },
  counts: { members: 1, workspaces: 1, adAccounts: 0, connections: 0 },
  createdAt: "2026-01-01T00:00:00.000Z",
});

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.warning).mockClear();
  navigation.reset({ pathname: "/admin" });
  routeApi(api, {
    "GET /auth/me": makeMe({ user: { isSuperAdmin: true } }),
    "GET /catalog": {},
    "GET /admin/settings/credentials": { groups: [] },
    "GET /admin/stats": { orgs: 2, users: 2, newOrgs30d: 0, liveConnections: 0, failingConnections: 0, syncRuns24h: 0, syncFailures24h: 0, mrr: 0, aiTokensUsedThisMonth: 0, aiSalesThisMonth: 0, byPlan: {} },
    "GET /admin/orgs": [org("o_live", "Live Co", "ACTIVE", false), org("o_done", "Done Co", "EXPIRED", true)],
    "GET /admin/sync-failures": [],
    "PATCH /admin/orgs/:id": { ok: true },
  });
});

const row = async (name: string) => (await screen.findByText(name)).closest("tr")!;

describe("Platform admin · expiring an organization", () => {
  it("shows each organization's status", async () => {
    renderWithProviders(<AdminPage />, { superAdmin: true });
    expect(within(await row("Live Co")).getByText("Active")).toBeInTheDocument();
    expect(within(await row("Done Co")).getByText("Expired")).toBeInTheDocument();
  });

  it("warns (not a green success) when marking expired, and only offers it while not expired", async () => {
    const { user } = renderWithProviders(<AdminPage />, { superAdmin: true });
    await user.click(within(await row("Done Co")).getByRole("button"));
    expect(screen.queryByRole("menuitem", { name: "Mark expired" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(within(await row("Live Co")).getByRole("button"));
    await user.click(await screen.findByRole("menuitem", { name: "Mark expired" }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Subscription expired", expect.anything()));
    expect(toast.success).not.toHaveBeenCalled();
  });
});
