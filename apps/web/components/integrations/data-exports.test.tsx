import type { DataExportDTO, DataExportsOverviewDTO } from "@ashniva/shared";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("next/link", () => import("@/test-utils/next-link"));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { toast } from "sonner";
import { api } from "@/lib/api";
import { navigation } from "@/test-utils/next-navigation";
import { renderWithProviders, routeApi } from "@/test-utils";
import { DataExportsSection } from "./data-exports";

const sheet: DataExportDTO = {
  id: "exp_1",
  kind: "GOOGLE_SHEETS",
  connectionId: "dc_1",
  connectionEmail: "analyst@example.com",
  spreadsheetId: "sheet_1",
  spreadsheetName: "Main · Ashniva export",
  spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet_1/edit",
  bqProjectId: null,
  bqDataset: null,
  bqLocation: null,
  datasets: ["campaign_daily", "leads"],
  includeContacts: false,
  enabled: true,
  pausedAt: "2026-12-09T01:00:00.000Z",
  pauseReason: "Google Sheets: Backend error",
  lastRunAt: null,
  lastSuccessAt: null,
  lastRun: { id: "run_1", trigger: "schedule", status: "FAILED", rowCounts: { campaign_daily: 4 }, error: "Google Sheets: Backend error", startedAt: "2026-12-09T01:00:00.000Z", finishedAt: null },
};

const overview = (o: Partial<DataExportsOverviewDTO> = {}): DataExportsOverviewDTO => ({
  configured: true,
  connections: [{ id: "dc_1", email: "analyst@example.com", status: "ACTIVE", purposes: ["SHEETS"], lastError: null, createdAt: "2026-12-01T00:00:00.000Z" }],
  exports: [sheet],
  timezone: "Asia/Kolkata",
  hour: 6,
  ...o,
});

let assign: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.mocked(api).mockReset();
  navigation.reset({ pathname: "/w/ws_1/integrations" });
  assign = vi.fn();
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, assign } });
});
afterEach(() => vi.restoreAllMocks());

describe("Exports section", () => {
  it("shows a paused Sheets export with its last run, and resumes it", async () => {
    const calls = routeApi(api, { "GET /workspaces/ws_1/exports": overview(), "PATCH /workspaces/ws_1/exports/exp_1": sheet });
    renderWithProviders(<DataExportsSection />);
    expect(await screen.findByText("Main · Ashniva export")).toBeInTheDocument();
    expect(screen.getByText(/Paused after failures/)).toBeInTheDocument();
    expect(screen.getByText(/Campaign daily: 4/)).toBeInTheDocument();
    screen.getByRole("button", { name: /Resume/ }).click();
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH" && (c.opts?.body as { resume?: boolean }).resume)).toBe(true));
  });

  it("offers BigQuery access to a Sheets-only sign-in", async () => {
    routeApi(api, { "GET /workspaces/ws_1/exports": overview(), "POST /workspaces/ws_1/exports/google/authorize": { url: "https://accounts.google.com/o/oauth2/v2/auth?x" } });
    renderWithProviders(<DataExportsSection />);
    (await screen.findByRole("button", { name: /Allow BigQuery/ })).click();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?x"));
    expect(vi.mocked(api)).toHaveBeenCalledWith("/workspaces/ws_1/exports/google/authorize", { method: "POST", body: { purposes: ["BIGQUERY"], connectionId: "dc_1" } });
  });

  it("is hidden from people who can't manage integrations and locked on plans without it", async () => {
    const { container } = renderWithProviders(<DataExportsSection />, { role: "ANALYST" });
    expect(container).toBeEmptyDOMElement();
    renderWithProviders(<DataExportsSection />, { org: { plan: "STARTER" } });
    expect(await screen.findByText(/is on the/)).toBeInTheDocument();
    expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
  });
});
