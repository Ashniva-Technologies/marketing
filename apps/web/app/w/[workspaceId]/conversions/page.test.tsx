import { DEFAULT_CONVERSION_MAPPINGS, type ConversionOverviewDTO } from "@ashniva/shared";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("next/link", () => import("@/test-utils/next-link"));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { api } from "@/lib/api";
import { renderWithProviders, routeApi } from "@/test-utils";
import ConversionsPage from "./page";

const stats = { sent: 0, failed: 0, skipped: 0, queued: 0, matchLeadId: null, matchEmail: null, matchPhone: null, medianMs: null, daily: [], lastSentAt: null };

const overview = (patch: Partial<ConversionOverviewDTO> = {}): ConversionOverviewDTO => ({
  available: true,
  destination: null,
  connections: [{ id: "con_1", name: "Sample Meta", sample: true, active: true }],
  stats,
  leadsError: null,
  currency: "INR",
  ...patch,
});

const destination: NonNullable<ConversionOverviewDTO["destination"]> = {
  id: "d1",
  platform: "META",
  connectionId: "con_1",
  datasetId: "123456789",
  datasetName: "CRM dataset",
  hasOwnToken: false,
  testEventCode: null,
  mappings: DEFAULT_CONVERSION_MAPPINGS,
  enabled: true,
  privacyAccepted: true,
  pausedAt: null,
  pauseReason: null,
  lastTestAt: null,
};

const event = {
  id: "e1", source: "lead", leadId: "l1", leadName: "Riya Sharma", campaignName: "Pune form", stage: "WON", eventName: "Converted",
  status: "FAILED", error: "Meta said no", attempts: 1, durationMs: 10, simulated: false, createdAt: new Date().toISOString(), sentAt: null,
};

const routes = (data: ConversionOverviewDTO) =>
  routeApi(api, {
    "GET /workspaces/ws_1/conversions": data,
    "GET /workspaces/ws_1/conversions/events": [event],
    "GET /workspaces/ws_1/conversions/datasets": [{ id: "123456789", name: "CRM dataset" }],
    "PUT /workspaces/ws_1/conversions/destination": destination,
    "POST /workspaces/ws_1/conversions/events/e1/retry": { queued: 1 },
  });

beforeEach(() => {
  vi.mocked(api).mockReset();
});

describe("Conversions page", () => {
  it("walks an owner through setup and saves before the test step", async () => {
    const calls = routes(overview());
    const { user } = renderWithProviders(<ConversionsPage />);
    expect(await screen.findByRole("heading", { name: "Set up Conversions API" })).toBeInTheDocument();
    const next = () => user.click(screen.getByRole("button", { name: /Continue/ }));
    await next();
    await user.click(await screen.findByRole("radio", { name: /CRM dataset/ }));
    await next();
    await next();
    expect(screen.getByRole("button", { name: /Continue/ })).toBeDisabled();
    await user.click(screen.getByRole("switch", { name: /privacy policy/ }));
    await next();
    expect(await screen.findByRole("heading", { name: "Send a test" })).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")?.opts?.body).toMatchObject({ connectionId: "con_1", datasetId: "123456789", privacyAccepted: true });
  });

  it("shows the live panel and retries a failed event", async () => {
    const calls = routes(overview({ destination, stats: { ...stats, failed: 1 } }));
    const { user } = renderWithProviders(<ConversionsPage />);
    expect(await screen.findByText("Live")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Retry Riya Sharma" }));
    expect(calls.some((c) => c.path.endsWith("/events/e1/retry"))).toBe(true);
  });

  it("gives an analyst no controls", async () => {
    routes(overview({ destination, stats: { ...stats, failed: 1 } }));
    renderWithProviders(<ConversionsPage />, { role: "ANALYST" });
    expect(await screen.findByText("Riya Sharma")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Settings|Turn off|Retry/ })).not.toBeInTheDocument();
  });

  it("shows a paused destination with its reason and a resume control", async () => {
    const paused = { ...destination, pausedAt: new Date().toISOString(), pauseReason: "Meta rejected the token" };
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/conversions": overview({ destination: paused, stats: { ...stats, failed: 1 } }),
      "GET /workspaces/ws_1/conversions/events": [event],
      "POST /workspaces/ws_1/conversions/toggle": { destination, queued: 0 },
    });
    const { user } = renderWithProviders(<ConversionsPage />);
    expect(await screen.findByText("Paused")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Meta rejected the token");
    await user.click(screen.getByRole("button", { name: "Resume" }));
    expect(calls.find((c) => c.path.endsWith("/toggle"))?.opts?.body).toEqual({ enabled: true });
  });

  it("marks a view-only role and keeps the failed reason visible", async () => {
    routes(overview({ destination, stats: { ...stats, failed: 1 } }));
    renderWithProviders(<ConversionsPage />, { role: "CLIENT" });
    expect(await screen.findByText("View only")).toBeInTheDocument();
    expect(await screen.findByText("Meta said no")).toBeInTheDocument();
  });

  it("offers an upgrade when the plan lacks it", async () => {
    routes(overview({ available: false }));
    renderWithProviders(<ConversionsPage />);
    expect(await screen.findByRole("link", { name: "View plans" })).toBeInTheDocument();
  });
});
