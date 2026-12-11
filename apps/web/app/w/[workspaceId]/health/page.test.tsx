import type { ClientHealthDetailDTO, ClientHealthOverviewDTO } from "@ashniva/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { toast } from "sonner";
import { api } from "@/lib/api";
import { renderWithProviders, routeApi } from "@/test-utils";
import { navigation } from "@/test-utils/next-navigation";
import ClientHealthPage from "./page";

const overview: ClientHealthOverviewDTO = {
  clients: [
    { workspaceId: "ws_2", workspaceName: "Zen Spa", score: 38, level: "at_risk", change7d: -14, day: "2026-12-10", topReason: "2 invoices overdue (₹48,000)", owner: { id: "user_1", name: "Asha" }, nps: -50, lastRating: 4, trend: [60, 52, 38] },
    { workspaceId: "ws_1", workspaceName: "Main workspace", score: 82, level: "healthy", change7d: 3, day: "2026-12-10", topReason: null, owner: null, nps: 100, lastRating: 10, trend: [78, 80, 82] },
  ],
  counts: { healthy: 1, watch: 0, at_risk: 1 },
  npsTrend: [{ month: "2026-11", nps: 0, responses: 2 }, { month: "2026-12", nps: 33, responses: 3 }],
  nps: 20,
};

const detail: ClientHealthDetailDTO = {
  workspaceId: "ws_1",
  workspaceName: "Main workspace",
  current: {
    score: 64,
    level: "watch",
    day: "2026-12-10",
    computedAt: "2026-12-10T01:00:00.000Z",
    reasons: ["Cost per lead is 40% over goal"],
    components: [
      { key: "results", label: "Results vs goals", weight: 25, applicable: true, score: 40, pointsLost: 15, detail: "Cost per lead is 40% over goal" },
      { key: "invoices", label: "Invoices", weight: 15, applicable: false, score: null, pointsLost: 0, detail: "No invoices yet" },
    ],
  } as ClientHealthDetailDTO["current"],
  history: [
    { day: "2026-12-09", score: 70, level: "healthy" },
    { day: "2026-12-10", score: 64, level: "watch" },
  ],
  settings: { ownerId: null, feedbackEnabled: false, feedbackEveryMonths: 1, feedbackDay: 5, nextFeedbackAt: null, lastFeedbackAt: null },
  team: [{ id: "user_1", name: "Asha" }],
  recipients: [{ name: "Rahul", email: "rahul@client.test" }],
  feedback: { nps: null, average: null, responses: 0, byRound: [], recent: [] },
  weights: [{ key: "results", label: "Results vs goals", weight: 25, description: "Leads, cost per lead and ROAS against the month's goals." }],
};

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(toast.success).mockClear();
  navigation.reset({ pathname: "/w/ws_1/health" });
});

describe("Client health page", () => {
  it("shows every client worst first with level counts and NPS", async () => {
    routeApi(api, { "GET /orgs/org_1/client-health": overview });
    renderWithProviders(<ClientHealthPage />);
    expect(await screen.findByText("Zen Spa")).toBeInTheDocument();
    expect(screen.getByText("2 invoices overdue (₹48,000)")).toBeInTheDocument();
    expect(screen.getByText("-14")).toBeInTheDocument();
    expect(screen.getByText("+20")).toBeInTheDocument();
    expect(screen.getAllByText("At risk").length).toBeGreaterThan(0);
    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Zen Spa");
    expect(screen.getByRole("link", { name: "Zen Spa" })).toHaveAttribute("href", "/w/ws_2/health?tab=client");
  });

  it("explains this client's score and sends the survey", async () => {
    navigation.reset({ pathname: "/w/ws_1/health", search: "tab=client" });
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/client-health": detail,
      "POST /workspaces/ws_1/client-health/feedback/send": { round: "2026-12", sent: 1, alreadyAnswered: 0 },
      "PUT /workspaces/ws_1/client-health/settings": detail,
    });
    renderWithProviders(<ClientHealthPage />);
    expect(await screen.findByText("Why this score")).toBeInTheDocument();
    expect(screen.getByText("64")).toBeInTheDocument();
    expect(screen.getByText("−15")).toBeInTheDocument();
    expect(screen.getAllByText("Cost per lead is 40% over goal").length).toBe(2);
    expect(screen.getByText("Rahul <rahul@client.test>")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Send survey now/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Survey sent to 1 person"));

    fireEvent.click(screen.getByRole("switch", { name: "Send the survey on a schedule" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved"));
    expect(calls.find((c) => c.method === "PUT")!.opts?.body).toEqual({ ownerId: null, feedbackEnabled: true, feedbackEveryMonths: 1, feedbackDay: 5 });
  });

  it("is closed to analysts", async () => {
    renderWithProviders(<ClientHealthPage />, { role: "ANALYST" });
    expect(await screen.findByText("You can't change client health")).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });
});
