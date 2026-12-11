import type { FeedbackPublicDTO } from "@ashniva/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));

import { renderWithProviders } from "@/test-utils";
import { navigation } from "@/test-utils/next-navigation";
import { FeedbackLinkPage, FeedbackSurvey, scoreFromQuery } from "./feedback-survey";

const base: FeedbackPublicDTO = {
  agency: "Bright Digital",
  workspace: "Acme",
  name: "Rahul Mehta",
  color: "#7c3aed",
  logoUrl: null,
  score: null,
  comment: null,
  respondedAt: null,
  expiresAt: "2026-12-31T00:00:00.000Z",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  navigation.reset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("scoreFromQuery", () => {
  it("accepts 0–10 only", () => {
    expect(scoreFromQuery("0")).toBe(0);
    expect(scoreFromQuery("10")).toBe(10);
    expect(scoreFromQuery("11")).toBeNull();
    expect(scoreFromQuery("-1")).toBeNull();
    expect(scoreFromQuery("7.5")).toBeNull();
    expect(scoreFromQuery(null)).toBeNull();
  });
});

describe("Feedback link page", () => {
  it("saves the number clicked in the email once, by POST, then takes a comment", async () => {
    navigation.reset({ search: "score=3" });
    const posts: unknown[] = [];
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { score: number; comment?: string | null };
        posts.push(body);
        return json({ ...base, score: body.score, comment: body.comment ?? null, respondedAt: "2026-12-10T05:00:00.000Z" });
      }
      return json(base);
    });
    renderWithProviders(<FeedbackLinkPage token="abc.def" />, { noWorkspace: true });
    expect(await screen.findByText("Rahul, how are we doing?")).toBeInTheDocument();
    await waitFor(() => expect(posts).toEqual([{ score: 3 }]));
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/portal/feedback/abc.def");
    expect(await screen.findByText(/Thank you! Your answer is saved/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "3" })).toHaveAttribute("aria-checked", "true");

    fireEvent.change(screen.getByLabelText(/What should we do better/), { target: { value: "Reports come late" } });
    fireEvent.click(screen.getByRole("button", { name: "Send comment" }));
    await waitFor(() => expect(posts).toEqual([{ score: 3 }, { score: 3, comment: "Reports come late" }]));
    // Still one auto-POST after re-renders.
    expect(posts.filter((p) => !(p as { comment?: string }).comment)).toHaveLength(1);
  });

  it("doesn't post again when the link's score is already saved", async () => {
    navigation.reset({ search: "score=9" });
    fetchMock.mockResolvedValue(json({ ...base, score: 9, respondedAt: "2026-12-09T05:00:00.000Z" }));
    renderWithProviders(<FeedbackLinkPage token="tok" />, { noWorkspace: true });
    expect(await screen.findByText(/Thank you! Your answer is saved/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([, init]) => (init as RequestInit | undefined)?.method !== "POST")).toBe(true);
  });

  it("explains a closed or unknown link", async () => {
    fetchMock.mockResolvedValue(json({ error: { code: "FEEDBACK_UNAVAILABLE", message: "This survey link isn't valid any more. Thank you anyway!" } }, 404));
    renderWithProviders(<FeedbackLinkPage token="bad" />, { noWorkspace: true });
    expect(await screen.findByText("This survey link isn't valid any more")).toBeInTheDocument();
  });
});

describe("FeedbackSurvey", () => {
  it("saves a clicked rating and shows the server's error", async () => {
    const onAnswer = vi.fn().mockRejectedValueOnce(new Error("This survey has closed. Thank you anyway!")).mockResolvedValue(undefined);
    renderWithProviders(<FeedbackSurvey data={base} onAnswer={onAnswer} />, { noWorkspace: true });
    fireEvent.click(screen.getByRole("radio", { name: "10" }));
    expect(await screen.findByText("This survey has closed. Thank you anyway!")).toBeInTheDocument();
    expect(onAnswer).toHaveBeenCalledWith({ score: 10, comment: null });
    expect(screen.getByLabelText(/What do you like most/)).toBeInTheDocument();
  });

  it("can't be answered read-only", () => {
    const onAnswer = vi.fn();
    renderWithProviders(<FeedbackSurvey data={base} onAnswer={onAnswer} initialScore={5} readOnly />, { noWorkspace: true });
    expect(screen.getByRole("radio", { name: "5" })).toBeDisabled();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
