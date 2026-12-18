import type { TaskDTO } from "@ashniva/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("next/link", () => import("@/test-utils/next-link"));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { api } from "@/lib/api";
import { navigation } from "@/test-utils/next-navigation";
import { renderWithProviders, routeApi } from "@/test-utils";
import TasksPage from "./page";

const task = (over: Partial<TaskDTO> = {}) =>
  ({ id: "t1", workspaceId: "ws_1", workspaceName: "Acme", title: "Write Diwali ad copy", status: "TODO", priority: "NORMAL", assignee: null, requestedBy: null, clientVisible: false, dueAt: null, overdue: false, comments: 0, attachments: [], ...over }) as unknown as TaskDTO;

beforeEach(() => {
  vi.mocked(api).mockReset();
  navigation.reset({ pathname: "/w/ws_1/tasks" });
});

describe("Tasks board", () => {
  it("moves a card to another column by dragging it, saving the new status", async () => {
    let patched: unknown;
    let status = "TODO";
    routeApi(api, {
      "GET /workspaces/ws_1/tasks": () => [task({ status: status as TaskDTO["status"] })],
      "PATCH /workspaces/ws_1/tasks/t1": (o) => {
        patched = o?.body;
        status = (o?.body as { status: string }).status;
        return {};
      },
    });
    renderWithProviders(<TasksPage />);
    const card = (await screen.findByText("Write Diwali ad copy")).closest("[draggable]")!;
    const done = screen.getByRole("region", { name: "Done" });
    const dataTransfer = { setData: vi.fn(), getData: vi.fn(() => "t1"), effectAllowed: "" };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(done, { dataTransfer });
    fireEvent.drop(done, { dataTransfer });
    await waitFor(() => expect(patched).toEqual({ status: "DONE" }));
    // The card sits in its new column (the server now agrees).
    await waitFor(() => expect(within(done).getByText("Write Diwali ad copy")).toBeInTheDocument());
  });

  it("puts the card back when the server refuses the move", async () => {
    routeApi(api, {
      "GET /workspaces/ws_1/tasks": [task()],
      "PATCH /workspaces/ws_1/tasks/t1": () => {
        throw new Error("no");
      },
    });
    renderWithProviders(<TasksPage />);
    const card = (await screen.findByText("Write Diwali ad copy")).closest("[draggable]")!;
    const done = screen.getByRole("region", { name: "Done" });
    const dataTransfer = { setData: vi.fn(), getData: vi.fn(() => "t1"), effectAllowed: "" };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(done, { dataTransfer });
    await waitFor(() => expect(within(screen.getByRole("region", { name: "To do" })).getByText("Write Diwali ad copy")).toBeInTheDocument());
  });
});
