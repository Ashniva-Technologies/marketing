import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("next/link", () => import("@/test-utils/next-link"));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { api } from "@/lib/api";
import { apiCalls, renderWithProviders, routeApi } from "@/test-utils";
import { navigation } from "@/test-utils/next-navigation";
import { AgentBubble } from "./agent-bubble";
import { AgentWorkspace } from "./agent-workspace";
import { makeMessage, makePlan, makeRun } from "./test-fixtures";

beforeEach(() => {
  vi.mocked(api).mockReset();
  navigation.reset({ pathname: "/w/ws_1/agent" });
  sessionStorage.clear();
});

describe("Agent page", () => {
  it("starts with the welcome board and previous runs; a brief starts a run and puts it in the URL", async () => {
    const run = makeRun({ id: "run_7", messages: [makeMessage({ role: "user", text: "Jaipur leads" })] });
    routeApi(api, {
      "GET /workspaces/ws_1/agent/runs": [{ id: "run_3", title: "Holi sale", status: "DONE", createdAt: new Date().toISOString() }],
      "POST /workspaces/ws_1/agent/runs": run,
      "GET /workspaces/ws_1/agent/runs/run_7": run,
    });
    const { user } = renderWithProviders(<AgentWorkspace />);
    expect(screen.getByRole("heading", { name: "Ashniva · AI Campaign Agent" })).toBeInTheDocument();
    expect(screen.getByText("Ashniva kaise kaam karti hai")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Steps" })).getByText("Brief").closest("li")).toHaveAttribute("aria-current", "step");
    expect(await screen.findByRole("link", { name: /Holi sale/ })).toHaveAttribute("href", "/w/ws_1/agent?run=run_3");

    await user.type(screen.getByRole("textbox", { name: "Ashniva ko batao" }), "Jaipur leads{Enter}");
    await waitFor(() => expect(navigation.router.replace).toHaveBeenCalledWith("/w/ws_1/agent?run=run_7", { scroll: false }));
    expect(apiCalls(api)).toContain("POST /workspaces/ws_1/agent/runs");
  });

  it("reopens a run from ?run=, shows the plan step and builds", async () => {
    navigation.reset({ pathname: "/w/ws_1/agent", search: { run: "run_1" } });
    const run = makeRun({ status: "PLANNED", plan: makePlan(), messages: [makeMessage({ kind: "plan", text: "Plan ready hai." })] });
    routeApi(api, {
      "GET /workspaces/ws_1/agent/runs": [],
      "GET /workspaces/ws_1/agent/runs/run_1": run,
      "POST /workspaces/ws_1/agent/runs/run_1/build": { ...run, status: "BUILDING" },
    });
    const { user } = renderWithProviders(<AgentWorkspace />);
    const board = await screen.findByRole("region", { name: "Live board" });
    expect(await within(board).findByText(/Meta · ₹30,000 \(60%\)/)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Steps" })).getByText("Plan").closest("li")).toHaveAttribute("aria-current", "step");
    await user.click(within(board).getByRole("button", { name: "Theek hai, banao" }));
    await waitFor(() => expect(apiCalls(api)).toContain("POST /workspaces/ws_1/agent/runs/run_1/build"));
  });

  it("is read-only without campaigns:edit", async () => {
    routeApi(api, { "GET /workspaces/ws_1/agent/runs": [] });
    renderWithProviders(<AgentWorkspace />, { role: "ANALYST" });
    expect(screen.getByRole("textbox", { name: "Ashniva ko batao" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Leads chahiye" })).not.toBeInTheDocument();
  });
});

describe("AgentBubble", () => {
  it("opens a compact chat sheet from any workspace page", async () => {
    navigation.reset({ pathname: "/w/ws_1/campaigns" });
    routeApi(api, {});
    const { user } = renderWithProviders(<AgentBubble />);
    await user.click(screen.getByRole("button", { name: /Ashniva se baat karo/ }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Ashniva · AI Campaign Agent")).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: /Poora page/ })).toHaveAttribute("href", "/w/ws_1/agent");
    expect(within(sheet).getByRole("textbox", { name: "Ashniva ko batao" })).toBeEnabled();
  });

  it("is hidden on the agent page and for people who can't edit campaigns", () => {
    navigation.reset({ pathname: "/w/ws_1/agent" });
    const { unmount } = renderWithProviders(<AgentBubble />);
    expect(screen.queryByRole("button", { name: /Ashniva se baat karo/ })).not.toBeInTheDocument();
    unmount();
    navigation.reset({ pathname: "/w/ws_1/overview" });
    renderWithProviders(<AgentBubble />, { role: "ANALYST" });
    expect(screen.queryByRole("button", { name: /Ashniva se baat karo/ })).not.toBeInTheDocument();
  });
});
