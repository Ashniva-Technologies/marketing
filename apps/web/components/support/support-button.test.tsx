import type { SupportTicketDTO } from "@ashniva/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn(), apiUpload: vi.fn() }));

import { api, apiUpload } from "@/lib/api";
import { makeMe, renderWithProviders, routeApi } from "@/test-utils";
import { SupportButton } from "./support-button";

const ticket = (o: Partial<SupportTicketDTO> = {}): SupportTicketDTO => ({
  id: "t1",
  key: "T-42",
  title: "Report is stuck",
  status: "RECEIVED",
  progress: "PENDING",
  priority: "MEDIUM",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  resolvedAt: null,
  context: null,
  live: true,
  ...o,
});

function setup(tickets: SupportTicketDTO[] = [], enabled = true) {
  routeApi(api, {
    "/auth/me": makeMe(),
    "/support/config": { enabled, unavailableReason: enabled ? null : "Support is not switched on for this app yet." },
    "/support/tickets": tickets,
    "/support/tickets/:id": () => ({ ...tickets[0], updates: [{ at: new Date().toISOString(), body: "We are looking into it." }] }),
  });
  renderWithProviders(<SupportButton orgId="org_1" />);
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(apiUpload).mockReset();
});

describe("SupportButton", () => {
  it("opens the panel with the new-ticket form", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /support/i }));
    expect(await screen.findByLabelText("Title")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /attach/i })).toBeInTheDocument();
  });

  it("says why support is unavailable instead of showing the form", async () => {
    setup([], false);
    await userEvent.click(screen.getByRole("button", { name: /support/i }));
    expect(await screen.findByText(/not switched on/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  });

  it("asks for a title and a description before sending", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /support/i }));
    await userEvent.click(await screen.findByRole("button", { name: /send to support/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/short title/i);
    expect(apiUpload).not.toHaveBeenCalled();
  });

  it("sends the ticket with its picture, then shows it in My tickets", async () => {
    const created = ticket();
    vi.mocked(apiUpload).mockResolvedValue(created);
    setup([created]);
    await userEvent.click(screen.getByRole("button", { name: /support/i }));
    await userEvent.type(await screen.findByLabelText("Title"), "Report is stuck");
    await userEvent.type(screen.getByLabelText("What happened?"), "It never finishes downloading.");
    const shot = new File([new Uint8Array([1, 2, 3])], "screen.png", { type: "image/png" });
    await userEvent.upload(document.querySelector('input[type="file"]')!, shot);
    expect(screen.getByText("screen.png")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /send to support/i }));

    await waitFor(() => expect(apiUpload).toHaveBeenCalledTimes(1));
    const [path, form] = vi.mocked(apiUpload).mock.calls[0]! as [string, FormData];
    expect(path).toBe("/support/tickets");
    expect(form.get("title")).toBe("Report is stuck");
    expect(form.get("orgId")).toBe("org_1");
    expect(form.get("requestId")).toBeTruthy();
    expect((form.getAll("files")[0] as File).name).toBe("screen.png");
    // The panel jumps to the ticket just raised and shows where it stands.
    expect(await screen.findByText("Report is stuck", { selector: "h3" })).toBeInTheDocument();
    expect(await screen.findByText("We are looking into it.")).toBeInTheDocument();
  });

  it("lists tickets as pending, in progress and solved", async () => {
    setup([ticket({ id: "a", title: "A", progress: "PENDING" }), ticket({ id: "b", title: "B", status: "IN_DEVELOPMENT", progress: "IN_PROGRESS" }), ticket({ id: "c", title: "C", status: "COMPLETED", progress: "SOLVED" })]);
    await userEvent.click(screen.getByRole("button", { name: /support/i }));
    await userEvent.click(await screen.findByRole("tab", { name: /my tickets/i }));
    const list = await screen.findByRole("list");
    expect(within(list).getByText("Pending")).toBeInTheDocument();
    expect(within(list).getByText("In progress")).toBeInTheDocument();
    expect(within(list).getByText("Solved")).toBeInTheDocument();
  });

  it("says a removed ticket was removed, with no progress steps", async () => {
    setup([ticket({ status: "REMOVED", progress: "REMOVED" })]);
    await userEvent.click(screen.getByRole("button", { name: /support/i }));
    await userEvent.click(await screen.findByRole("tab", { name: /my tickets/i }));
    await userEvent.click(await screen.findByRole("button", { name: /report is stuck/i }));

    expect(await screen.findByText(/removed this ticket/i)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Ticket progress" })).not.toBeInTheDocument();
    expect(screen.queryByText("Replies from the team")).not.toBeInTheDocument();
  });

  it("refuses a file Desk would not take", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /support/i }));
    await screen.findByLabelText("Title");
    const exe = new File(["MZ"], "run.exe", { type: "application/x-msdownload" });
    await userEvent.upload(document.querySelector('input[type="file"]')!, exe, { applyAccept: false });
    expect(await screen.findByRole("alert")).toHaveTextContent(/not a picture/i);
    expect(screen.queryByText("run.exe")).not.toBeInTheDocument();
  });
});
