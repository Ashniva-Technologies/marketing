import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { taraMood } from "./agent-ui";
import { TaraAvatar } from "./tara-avatar";

describe("TaraAvatar", () => {
  it.each(["idle", "thinking", "happy", "sorry"] as const)("renders the %s mood", (mood) => {
    const { container } = render(<TaraAvatar mood={mood} />);
    expect(screen.getByTestId("tara-avatar")).toHaveAttribute("data-mood", mood);
    expect(container.querySelector(`[data-eyes="${mood}"]`)).not.toBeNull();
  });

  it("draws ^^ eyes (no round eyes) when happy, and brows when sorry", () => {
    const { container, rerender } = render(<TaraAvatar mood="happy" />);
    expect(container.querySelectorAll("ellipse.tara-eye")).toHaveLength(0);
    rerender(<TaraAvatar mood="sorry" />);
    expect(container.querySelectorAll("ellipse.tara-eye")).toHaveLength(2);
  });

  it("is decorative unless labelled, and sizes follow the prop", () => {
    const { container, rerender } = render(<TaraAvatar size="lg" />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("svg")).toHaveAttribute("width", "56");
    rerender(<TaraAvatar size="sm" label="Ashniva" float={false} />);
    expect(screen.getByRole("img", { name: "Ashniva" })).toHaveAttribute("width", "32");
    expect(screen.getByTestId("tara-avatar")).not.toHaveClass("tara-float");
  });

  it("picks a mood from the run", () => {
    expect(taraMood(null)).toBe("idle");
    expect(taraMood(null, true)).toBe("thinking");
    expect(taraMood({ status: "BUILDING" })).toBe("thinking");
    expect(taraMood({ status: "FAILED" })).toBe("sorry");
    expect(taraMood({ status: "DONE", launch: [{ ok: true }] })).toBe("happy");
    expect(taraMood({ status: "DONE", launch: [{ ok: false }] })).toBe("idle");
  });
});
