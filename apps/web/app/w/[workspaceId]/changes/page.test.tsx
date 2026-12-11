import type { ChangeLogEntryDTO, ChangeReasonSuggestionDTO } from "@ashniva/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { toast } from "sonner";
import { api } from "@/lib/api";
import { renderWithProviders, routeApi } from "@/test-utils";
import ChangeLogPage from "./page";

const entry = (o: Partial<ChangeLogEntryDTO>): ChangeLogEntryDTO => ({
  id: "cl_1",
  day: "2026-12-08",
  happenedAt: "2026-12-08T06:00:00.000Z",
  kind: "budget",
  title: "Raised Diwali Sale's daily budget from ₹1,000 to ₹1,500",
  autoTitle: "Raised Diwali Sale's daily budget from ₹1,000 to ₹1,500",
  edited: false,
  reason: null,
  reasonSource: null,
  hidden: false,
  source: "audit",
  via: null,
  by: "Asha",
  ...o,
});

const budget = entry({});
const paused = entry({ id: "cl_2", day: "2026-12-05", kind: "pause", title: "Paused Old Promo", autoTitle: "Paused Old Promo", via: "Rule: CPL guard", by: null });
const hidden = entry({ id: "cl_3", day: "2026-12-04", kind: "other", title: "Renamed an ad set", autoTitle: "Renamed an ad set", hidden: true });

const suggestion: ChangeReasonSuggestionDTO = {
  reason: "It brought leads at ₹420 each in the 7 days before, the best of all campaigns.",
  source: "AI",
  fallbackReason: null,
  facts: { change: budget.title, day: budget.day, currency: "INR", before: { days: 7, spend: "₹7,000", results: 16, costPerResult: "₹420" }, after: null, campaign: "Diwali Sale" },
};

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(toast.success).mockClear();
});

describe("Change log page", () => {
  it("lists visible changes by day and shows hidden ones on request", async () => {
    routeApi(api, { "GET /workspaces/ws_1/change-log": [budget, paused, hidden] });
    renderWithProviders(<ChangeLogPage />);
    expect(await screen.findByText(budget.title)).toBeInTheDocument();
    expect(screen.getByText("Paused Old Promo")).toBeInTheDocument();
    expect(screen.getByText("Rule: CPL guard")).toBeInTheDocument();
    expect(screen.getByText("2 shown to the client, 1 hidden.")).toBeInTheDocument();
    expect(screen.queryByText("Renamed an ad set")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Show hidden changes" }));
    expect(screen.getByText("Renamed an ad set")).toBeInTheDocument();
  });

  it("hides an entry from the client", async () => {
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/change-log": [budget],
      "PATCH /workspaces/ws_1/change-log/cl_1": { ...budget, hidden: true },
    });
    renderWithProviders(<ChangeLogPage />);
    fireEvent.click(await screen.findByRole("button", { name: `Hide “${budget.title}” from the client` }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Hidden from the client"));
    expect(calls.find((c) => c.method === "PATCH")!.opts?.body).toEqual({ hidden: true });
  });

  it("saves an AI reason unchanged as an AI reason, and an edited one as the team's", async () => {
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/change-log": [budget],
      "POST /workspaces/ws_1/change-log/cl_1/suggest-reason": suggestion,
      "PATCH /workspaces/ws_1/change-log/cl_1": (opts) => ({ ...budget, ...(opts?.body as object) }),
    });
    renderWithProviders(<ChangeLogPage />);
    fireEvent.click(await screen.findByRole("button", { name: `Edit “${budget.title}”` }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Suggest with AI/ }));
    expect(await within(dialog).findByDisplayValue(suggestion.reason)).toBeInTheDocument();
    expect(within(dialog).getByText(/Written by AI from the campaign's numbers/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Change saved"));
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.opts?.body).toEqual({ title: budget.title, reason: suggestion.reason, reasonFromAi: true });

    fireEvent.click(await screen.findByRole("button", { name: `Edit “${budget.title}”` }));
    const again = await screen.findByRole("dialog");
    fireEvent.change(within(again).getByLabelText("Why"), { target: { value: "Best cost per lead last week." } });
    fireEvent.click(within(again).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.opts?.body).toEqual({ title: budget.title, reason: "Best cost per lead last week.", reasonFromAi: false });
  });

  it("adds a manual change", async () => {
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/change-log": [],
      "POST /workspaces/ws_1/change-log": entry({ id: "cl_9", source: "manual", title: "New landing page" }),
    });
    renderWithProviders(<ChangeLogPage />);
    expect(await screen.findByText("No changes yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add a change/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("What changed"), { target: { value: "New landing page" } });
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "The old one was slow on phones." } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Change added"));
    expect(calls.find((c) => c.method === "POST")!.opts?.body).toEqual({ title: "New landing page", reason: "The old one was slow on phones.", kind: "other" });
  });

  it("is closed to clients without task access", async () => {
    renderWithProviders(<ChangeLogPage />, { role: "CLIENT" });
    expect(await screen.findByText("You can't change the change log")).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });
});
