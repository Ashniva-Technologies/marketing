import type { ClientUpdateDTO, ClientUpdateFacts, ClientUpdateSettingsDTO, WorkspaceGoalsDTO } from "@ashniva/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { toast } from "sonner";
import { api } from "@/lib/api";
import { renderWithProviders, routeApi } from "@/test-utils";
import ClientUpdatesPage from "./page";

const v = (display: string, changePct: number | null = null) => ({ value: 1, previous: 1, changePct, display, previousDisplay: display });
const facts: ClientUpdateFacts = {
  workspace: "Acme",
  agency: "Bright",
  currency: "INR",
  period: { from: "2026-12-07", to: "2026-12-13", days: 7, label: "7–13 Dec 2026" },
  previousPeriod: { from: "2026-11-30", to: "2026-12-06" },
  metrics: { spend: v("₹9,800", 75), leads: v("14", 100), qualifiedLeads: v("3"), conversions: v("21"), revenue: v("₹42,000"), costPerLead: v("₹700.00"), roas: v("4.29×") },
  goals: null,
  pacing: null,
  topCampaigns: [],
  bottomCampaigns: [],
  changes: [],
  campaignsRunning: 2,
  website: null,
};

const settings: ClientUpdateSettingsDTO = {
  enabled: true,
  frequency: "weekly",
  dayOfWeek: 1,
  dayOfMonth: 1,
  hour: 9,
  minute: 0,
  language: "en",
  reviewMode: "review",
  channels: ["email", "whatsapp"],
  contacts: [{ name: "Rahul", email: "rahul@client.test", whatsapp: "919876543210" }],
  whatsappAccountId: null,
  whatsappTemplate: null,
  whatsappLanguage: null,
  attachReportId: null,
  milestones: ["budget_80"],
  nextRunAt: "2026-12-21T03:30:00.000Z",
  lastRunAt: null,
  timezone: "Asia/Kolkata",
  link: "https://reports.bright.test/",
  linkSource: "portal",
  whatsappNumbers: [],
  reports: [],
  suggestedEmails: [],
  aiAvailable: true,
  planAllowed: true,
};

const pending: ClientUpdateDTO = {
  id: "cu_1",
  kind: "summary",
  milestone: null,
  periodStart: "2026-12-07",
  periodEnd: "2026-12-13",
  language: "en",
  source: "AI",
  subject: "Acme: your update for 7–13 Dec 2026",
  text: "We spent ₹9,800 and got 14 leads.\n\nDiwali did best.\n\nWe will move budget.",
  shortText: "7–13 Dec 2026: ₹9,800 spent, 14 leads.",
  link: "https://reports.bright.test/",
  status: "pending_review",
  error: null,
  facts,
  unknownNumbers: [],
  createdAt: "2026-12-14T03:30:00.000Z",
  sentAt: null,
  reviewedBy: null,
  deliveries: [],
};

const goals: WorkspaceGoalsDTO = { month: "2026-12", goals: { leads: 100, cpl: null, roas: null, revenue: null, spend: null }, setFor: "2026-12", progress: null };

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(toast.success).mockClear();
});

describe("Client updates settings", () => {
  it("warns about numbers that aren't in the data and sends the edited text for approval", async () => {
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/client-updates/settings": settings,
      "GET /workspaces/ws_1/client-updates": [pending],
      "GET /workspaces/ws_1/goals": goals,
      "POST /workspaces/ws_1/client-updates/cu_1/approve": { ...pending, status: "sent" },
    });
    renderWithProviders(<ClientUpdatesPage />);
    const box = await screen.findByLabelText("Update");
    expect(screen.getByText("Waiting for your review")).toBeInTheDocument();
    expect(screen.getByText(/https:\/\/reports\.bright\.test\/ \(your client portal\)/)).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "We spent ₹9,800 and got 99 leads.\n\nDiwali did best.\n\nWe will move budget." } });
    expect(await screen.findByText(/These numbers aren't in this period's data: 99/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Send to client/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Update sent to your client"));
    const approve = calls.find((c) => c.path.endsWith("/approve"))!;
    expect(approve.opts?.body).toEqual({ text: "We spent ₹9,800 and got 99 leads.\n\nDiwali did best.\n\nWe will move budget.", subject: pending.subject });
  });

  it("is closed to analysts", async () => {
    routeApi(api, { "GET /workspaces/ws_1/goals": goals });
    renderWithProviders(<ClientUpdatesPage />, { role: "ANALYST" });
    expect(await screen.findByText("You can't change client updates")).toBeInTheDocument();
  });
});
