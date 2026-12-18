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

    await user.click(screen.getByRole("button", { name: "Hamari website" }));
    await user.click(screen.getByRole("button", { name: "Platform ka lead form" }));
    expect(screen.getByRole("button", { name: /Platform ka lead form/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Hamari website" })).toHaveAttribute("aria-pressed", "false");
    expect(send).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "25–45" }));
    await user.click(screen.getByRole("button", { name: "18–24" }));
    await user.type(screen.getByRole("textbox", { name: /Kis umar ke log/ }), "55+ bhi");
    expect(send).toBeEnabled();
    await user.click(send);
    expect(onSubmit).toHaveBeenCalledWith({ answers: { q_dest: "LEAD_FORM", q_age: ["25-45", "18-24", "55+ bhi"] } });
  });

  it("toggles a single chip off again and blocks submit while pending or disabled", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const [q] = makeQuestions();
    const { rerender } = render(<QuestionChips questions={[q!]} onSubmit={onSubmit} />);
    await user.click(screen.getByRole("button", { name: "Hamari website" }));
    await user.click(screen.getByRole("button", { name: /Hamari website/ }));
    expect(screen.getByRole("button", { name: "Send answers" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Hamari website" }));
    rerender(<QuestionChips questions={[q!]} onSubmit={onSubmit} pending />);
    expect(screen.getByRole("button", { name: "Send answers" })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("answerValue: typed text replaces the chip for single questions", () => {
    const [single, multi] = makeQuestions();
    expect(answerValue(single!, { picked: ["WEBSITE"], text: "  " })).toBe("WEBSITE");
    expect(answerValue(single!, { picked: [], text: "WhatsApp par" })).toBe("WhatsApp par");
    expect(answerValue(multi!, { picked: [], text: "" })).toBeNull();
    expect(answerValue(single!, undefined)).toBeNull();
  });
});
