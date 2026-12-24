import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { answerValue, QuestionChips } from "./question-chips";
import { makeQuestions } from "./test-fixtures";

describe("QuestionChips", () => {
  it("submits single and multi answers, with typed text added to a multi answer", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<QuestionChips questions={makeQuestions()} onSubmit={onSubmit} />);
    const send = screen.getByRole("button", { name: "Send answers" });
    expect(send).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Our website" }));
    await user.click(screen.getByRole("button", { name: "Lead form on the platform" }));
    expect(screen.getByRole("button", { name: /Lead form on the platform/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Our website" })).toHaveAttribute("aria-pressed", "false");
    expect(send).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "25–45" }));
    await user.click(screen.getByRole("button", { name: "18–24" }));
    await user.type(screen.getByRole("textbox", { name: /What age group/ }), "55+ too");
    expect(send).toBeEnabled();
    await user.click(send);
    expect(onSubmit).toHaveBeenCalledWith({ answers: { q_dest: "LEAD_FORM", q_age: ["25-45", "18-24", "55+ too"] } });
  });

  it("toggles a single chip off again and blocks submit while pending or disabled", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const [q] = makeQuestions();
    const { rerender } = render(<QuestionChips questions={[q!]} onSubmit={onSubmit} />);
    await user.click(screen.getByRole("button", { name: "Our website" }));
    await user.click(screen.getByRole("button", { name: /Our website/ }));
    expect(screen.getByRole("button", { name: "Send answers" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Our website" }));
    rerender(<QuestionChips questions={[q!]} onSubmit={onSubmit} pending />);
    expect(screen.getByRole("button", { name: "Send answers" })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("answerValue: typed text replaces the chip for single questions", () => {
    const [single, multi] = makeQuestions();
    expect(answerValue(single!, { picked: ["WEBSITE"], text: "  " })).toBe("WEBSITE");
    expect(answerValue(single!, { picked: [], text: "On WhatsApp" })).toBe("On WhatsApp");
    expect(answerValue(multi!, { picked: [], text: "" })).toBeNull();
    expect(answerValue(single!, undefined)).toBeNull();
  });
});
