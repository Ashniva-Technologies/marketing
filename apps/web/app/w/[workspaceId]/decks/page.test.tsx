import type { MeetingDeckDTO } from "@ashniva/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { toast } from "sonner";
import { api } from "@/lib/api";
import { renderWithProviders, routeApi } from "@/test-utils";
import MeetingDecksPage from "./page";

const ready: MeetingDeckDTO = {
  id: "deck_1",
  kind: "monthly",
  title: "Acme · November 2026 review",
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  language: "en",
  status: "ready",
  error: null,
  sharedInPortal: false,
  hasPptx: true,
  hasPdf: true,
  createdAt: "2026-12-01T04:00:00.000Z",
  readyAt: "2026-12-01T04:01:00.000Z",
  createdBy: "Asha",
};

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(toast.success).mockClear();
});

describe("Meeting decks page", () => {
  it("downloads both formats and shares a deck in the portal", async () => {
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/meeting-decks": [ready],
      "PATCH /workspaces/ws_1/meeting-decks/deck_1": { ...ready, sharedInPortal: true },
    });
    renderWithProviders(<MeetingDecksPage />);
    expect(await screen.findByText(ready.title)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /PowerPoint/ })).toHaveAttribute("href", "/api/workspaces/ws_1/meeting-decks/deck_1/download?format=pptx");
    expect(screen.getByRole("link", { name: /PDF/ })).toHaveAttribute("href", "/api/workspaces/ws_1/meeting-decks/deck_1/download?format=pdf");
    fireEvent.click(screen.getByRole("switch", { name: `Share ${ready.title} in the client portal` }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Shared in the client portal"));
    expect(calls.find((c) => c.method === "PATCH")!.opts?.body).toEqual({ sharedInPortal: true });
  });

  it("queues a new deck", async () => {
    const calls = routeApi(api, {
      "GET /workspaces/ws_1/meeting-decks": [],
      "POST /workspaces/ws_1/meeting-decks": { ...ready, status: "queued", hasPptx: false, hasPdf: false },
    });
    renderWithProviders(<MeetingDecksPage />);
    expect(await screen.findByText("No decks yet")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /New deck/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Make deck" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Making your deck. It shows here when it's ready."));
    expect(calls.find((c) => c.method === "POST")!.opts?.body).toEqual({ kind: "monthly", language: "en" });
  });

  it("shows a failed deck's error", async () => {
    routeApi(api, { "GET /workspaces/ws_1/meeting-decks": [{ ...ready, status: "failed", error: "No data for this period", hasPptx: false, hasPdf: false }] });
    renderWithProviders(<MeetingDecksPage />);
    expect(await screen.findByText("No data for this period")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });
});
