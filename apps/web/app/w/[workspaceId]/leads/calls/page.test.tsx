import { screen, within } from "@testing-library/react";
import type { CallDTO, CallListDTO, CallProviderDTO } from "@ashniva/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("next/link", () => import("@/test-utils/next-link"));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { api } from "@/lib/api";
import { navigation } from "@/test-utils/next-navigation";
import { hydrateDateRange, renderWithProviders, routeApi } from "@/test-utils";
import CallsPage from "./page";

const provider: CallProviderDTO = {
  connected: true,
  provider: "exotel",
  accountSid: "acme1",
  apiHost: "api.in.exotel.com",
  forwardTo: "+91 98100 00001",
  recordCalls: true,
  aiEnabled: true,
  qualifyLeads: true,
  missedCallAlert: true,
  allowedIps: null,
  lastWebhookAt: null,
  lastError: null,
  aiAudioSupported: true,
};

const call = (over: Partial<CallDTO> = {}): CallDTO => ({
  id: "c1",
  startedAt: "2026-12-09T05:00:00.000Z",
  from: "+919811122334",
  to: "08040005555",
  status: "answered",
  answered: true,
  durationSec: 95,
  hasRecording: true,
  verified: true,
  numberLabel: "Google search",
  leadId: "l1",
  leadName: "Asha",
  newLead: true,
  platform: "GOOGLE",
  campaignId: "cmp1",
  campaignName: "Diwali Search",
  sourceLabel: "Google search",
  clickIdType: "gclid",
  aiStatus: "done",
  aiError: null,
  intent: "2BHK price",
  qualified: true,
  summary: "Asked the price and booked a visit.",
  sentiment: "positive",
  outcome: "booked",
  nextStep: "Confirm the visit.",
  transcript: "Caller: Hi",
  ...over,
});

const list = (calls: CallDTO[]): CallListDTO => ({ calls, total: calls.length, page: 1, pageSize: 50, totals: { calls: calls.length, answered: 1, missed: 0, qualified: 1, avgDurationSec: 95 }, timezone: "Asia/Kolkata" });

beforeEach(() => {
  vi.mocked(api).mockReset();
  hydrateDateRange();
  navigation.reset({ pathname: "/w/ws_1/leads/calls" });
});

describe("Calls page", () => {
  it("lists calls with source and AI score, and plays the recording through the proxy", async () => {
    routeApi(api, {
      "GET /workspaces/ws_1/calls/provider": provider,
      "GET /workspaces/ws_1/calls": list([call()]),
      "GET /workspaces/ws_1/calls/by-campaign": { currency: "INR", rows: [], totals: { campaignId: null, name: "All calls", platform: null, spend: 0, calls: 0, answered: 0, qualified: 0, costPerQualifiedCall: null } },
    });
    const { user } = renderWithProviders(<CallsPage />);
    const table = await screen.findByTestId("calls-table");
    expect(within(table).getByText("Google Ads · Diwali Search")).toBeInTheDocument();
    expect(within(table).getByText(/Qualified · Booked/)).toBeInTheDocument();
    await user.click(within(table).getByRole("button", { name: "Asha" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Asked the price and booked a visit.")).toBeInTheDocument();
    expect(within(dialog).getByTestId("call-recording")).toHaveAttribute("src", "/api/workspaces/ws_1/calls/c1/recording");
  });

  it("hides the recording from members who can't manage leads, and offers setup when nothing is connected", async () => {
    routeApi(api, { "GET /workspaces/ws_1/calls/provider": provider, "GET /workspaces/ws_1/calls": list([call({ from: "••••2334", transcript: null })]), "GET /workspaces/ws_1/calls/by-campaign": { currency: "INR", rows: [], totals: { calls: 0 } } });
    const { user, unmount } = renderWithProviders(<CallsPage />, { role: "ANALYST" });
    await user.click(await screen.findByRole("button", { name: "Asha" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByTestId("call-recording")).toBeNull();
    unmount();

    routeApi(api, { "GET /workspaces/ws_1/calls/provider": { ...provider, connected: false, provider: null } });
    renderWithProviders(<CallsPage />);
    expect(await screen.findByText("Call tracking isn't set up")).toBeInTheDocument();
  });
});
