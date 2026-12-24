import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => import("@/test-utils/next-link"));

import { renderWithProviders } from "@/test-utils";
import { AgentChat, TARA_WELCOME, type AgentChatProps } from "./agent-chat";
import { makeMessage, makePlan, makeQuestions, makeRun } from "./test-fixtures";

const handlers = () => ({
  onSend: vi.fn(),
  onAnswer: vi.fn(),
  onApprovePlan: vi.fn(),
  onEditPlan: vi.fn(),
  onLaunch: vi.fn(),
});
const renderChat = (p: Partial<AgentChatProps> = {}) => {
  const h = handlers();
  const r = renderWithProviders(<AgentChat run={null} canEdit pendingAction={null} pendingText={null} {...h} {...p} />, { noWorkspace: true });
  return { ...r, h: { ...h, ...p } };
};

describe("AgentChat", () => {
  it("welcomes, offers example chips that prefill the box, and sends the brief", async () => {
    const { user, h } = renderChat();
    expect(screen.getByText(TARA_WELCOME)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Get leads" }));
    const box = screen.getByRole("textbox", { name: "Tell Ashniva" });
    expect(box).toHaveValue("I want more leads — ");
    await user.type(box, "Jaipur, ₹50k{Enter}");
    expect(h.onSend).toHaveBeenCalledWith("I want more leads — Jaipur, ₹50k");
    expect(box).toHaveValue("");
  });

  it("puts the text back when sending fails", async () => {
    const { user } = renderChat({ onSend: vi.fn().mockRejectedValue(new Error("nope")) });
    const box = screen.getByRole("textbox", { name: "Tell Ashniva" });
    await user.type(box, "Leads on Meta");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(box).toHaveValue("Leads on Meta"));
  });

  it("mic is a disabled Phase 2 placeholder", () => {
    renderChat();
    expect(screen.getByLabelText(/Voice input is coming soon/)).toBeInTheDocument();
  });

  it("shows the pending message and typing dots while waiting", () => {
    renderChat({ pendingAction: "start", pendingText: "I want to run a Diwali offer" });
    expect(screen.getByText("I want to run a Diwali offer")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Thinking…");
  });

  it("answers Ashniva's latest questions with chips", async () => {
    const onAnswer = vi.fn();
    const run = makeRun({ messages: [makeMessage({ kind: "questions", text: "Just 2 quick questions:", data: makeQuestions() })] });
    const { user } = renderChat({ run, onAnswer });
    await user.click(screen.getByRole("button", { name: "Lead form on the platform" }));
    await user.click(screen.getByRole("button", { name: "25–45" }));
    await user.click(screen.getByRole("button", { name: "Send answers" }));
    expect(onAnswer).toHaveBeenCalledWith({ answers: { q_dest: "LEAD_FORM", q_age: ["25-45"] } });
  });

  it("plan message: approve and change budget; nothing without permission", async () => {
    const run = makeRun({ status: "PLANNED", plan: makePlan(), messages: [makeMessage({ kind: "plan", text: "The plan is ready, see it on the right." })] });
    const { user, h, unmount } = renderChat({ run });
    await user.click(screen.getByRole("button", { name: "Looks good, build it" }));
    expect(h.onApprovePlan).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /Change budget/ }));
    expect(h.onEditPlan).toHaveBeenCalled();
    unmount();
    renderChat({ run, canEdit: false });
    expect(screen.queryByRole("button", { name: "Looks good, build it" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Tell Ashniva" })).toBeDisabled();
  });

  it("compact mode links to the full board", () => {
    const run = makeRun({ status: "REVIEW", messages: [makeMessage({ kind: "review", text: "Done! Please review." })] });
    renderChat({ run, compact: true, boardHref: "/w/ws_1/agent?run=run_1" });
    expect(screen.getByRole("link", { name: /Open the review board/ })).toHaveAttribute("href", "/w/ws_1/agent?run=run_1");
    expect(screen.getByRole("textbox", { name: "Tell Ashniva" })).toBeDisabled();
  });

  it("offers a gentle retry when the run failed", async () => {
    const onRetry = vi.fn();
    const run = makeRun({ status: "FAILED", plan: makePlan(), error: "Meta rejected the token" });
    const { user } = renderChat({ run, onRetry });
    expect(screen.getByText("Meta rejected the token")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Fix it for me/ }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("types out Ashniva's newest line, with the full text for screen readers", () => {
    const run = makeRun({ messages: [makeMessage({ text: "The plan is ready!", createdAt: new Date().toISOString() })] });
    const { container } = renderChat({ run });
    expect(container.querySelector(".sr-only:not(:empty)")).not.toBeNull();
    expect(screen.getAllByText("The plan is ready!").some((el) => el.classList.contains("sr-only"))).toBe(true);
  });
});
