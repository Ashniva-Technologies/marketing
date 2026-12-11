import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PaceBar, PacingBadge } from "./pacing-ui";

describe("pacing UI", () => {
  it("labels the status", () => {
    render(<PacingBadge status="under" />);
    expect(screen.getByText("Under-pacing")).toBeTruthy();
  });

  it("describes spend and the expected pace, capped at the budget", () => {
    render(<PaceBar spent={6000} expected={10000} budget={31000} status="under" />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Spent 19% of the budget; 32% expected by now");
    render(<PaceBar spent={50000} expected={10000} budget={31000} status="over" />);
    expect(screen.getAllByRole("img")[1]!.getAttribute("aria-label")).toBe("Spent 100% of the budget; 32% expected by now");
  });
});
