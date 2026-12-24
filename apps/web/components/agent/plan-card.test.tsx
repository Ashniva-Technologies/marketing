import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PlanCard, rebalanceShares, toPercents } from "./plan-card";
import { makePlan } from "./test-fixtures";

const base = { currency: "INR", period: "TOTAL" as const, canEdit: true, active: true, pending: null, onApprove: vi.fn(), onChange: vi.fn(), onEditingChange: vi.fn() };

describe("plan shares math", () => {
  it("turns shares into whole percents that add up to 100", () => {
    expect(toPercents([0.6, 0.4])).toEqual([60, 40]);
    expect(toPercents([1 / 3, 1 / 3, 1 / 3])).toEqual([34, 33, 33]);
    expect(toPercents([0, 0])).toEqual([50, 50]);
    expect(toPercents([])).toEqual([]);
  });

  it("rebalances the other sliders in proportion and keeps 100", () => {
    expect(rebalanceShares([60, 40], 0, 75)).toEqual([75, 25]);
    expect(rebalanceShares([50, 30, 20], 0, 80)).toEqual([80, 12, 8]);
    expect(rebalanceShares([100, 0, 0], 0, 40)).toEqual([40, 30, 30]);
    expect(rebalanceShares([60, 40], 1, 140)).toEqual([0, 100]);
    expect(rebalanceShares([70], 0, 10)).toEqual([100]);
    for (const v of [0, 13, 37, 99]) expect(rebalanceShares([33, 33, 34], 2, v).reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe("PlanCard", () => {
  it("shows allocations, structure, warnings, skipped platforms and the no-forecast note", () => {
    render(<PlanCard plan={makePlan()} editing={false} {...base} />);
    expect(screen.getByRole("heading", { name: /Plan · ₹50,000 total/ })).toBeInTheDocument();
    expect(screen.getByText(/Meta · ₹30,000 \(60%\)/)).toBeInTheDocument();
    expect(screen.getByText(/Google · ₹20,000 \(40%\)/)).toBeInTheDocument();
    expect(screen.getByText(/1 Leads campaign → 2 ad sets/)).toBeInTheDocument();
    expect(screen.getByText("Not enough data to forecast yet")).toBeInTheDocument();
    expect(screen.getByText("The budget is low, so results will come slowly")).toBeInTheDocument();
    expect(screen.getByText(/Coming in phase 2/)).toBeInTheDocument();
    expect(screen.getByText("~12K")).toBeInTheDocument();
  });

  it("shows forecast ranges when there is history", () => {
    render(<PlanCard plan={makePlan({ forecast: { results: { low: 120, high: 180 }, costPerResult: { low: 280, high: 410 }, basis: "" } })} editing={false} {...base} />);
    expect(screen.getByText("120–180")).toBeInTheDocument();
    expect(screen.getByText("₹280–₹410")).toBeInTheDocument();
  });

  it("approves, and opens the budget editor", async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn();
    const onEditingChange = vi.fn();
    render(<PlanCard plan={makePlan()} editing={false} {...base} onApprove={onApprove} onEditingChange={onEditingChange} />);
    await user.click(screen.getByRole("button", { name: "Looks good, build it" }));
    expect(onApprove).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /Change budget/ }));
    expect(onEditingChange).toHaveBeenCalledWith(true);
  });

  it("hides the buttons without permission or after the plan step", () => {
    const { rerender } = render(<PlanCard plan={makePlan()} editing={false} {...base} canEdit={false} />);
    expect(screen.queryByRole("button", { name: "Looks good, build it" })).not.toBeInTheDocument();
    rerender(<PlanCard plan={makePlan()} editing={false} {...base} active={false} />);
    expect(screen.queryByRole("button", { name: "Looks good, build it" })).not.toBeInTheDocument();
  });

  it("budget editor: sliders stay at 100% and save sends shares + total", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PlanCard plan={makePlan()} editing {...base} onChange={onChange} />);
    const meta = screen.getByRole("slider", { name: "Meta" });
    const google = screen.getByRole("slider", { name: "Google" });
    fireEvent.change(meta, { target: { value: "80" } });
    expect(google).toHaveValue("20");
    expect(screen.getByText("Total: 100%")).toBeInTheDocument();
    const total = screen.getByLabelText(/Total budget/);
    await user.clear(total);
    await user.type(total, "60000");
    expect(screen.getByText(/80% · ₹48,000/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Update plan/ }));
    expect(onChange).toHaveBeenCalledWith({ shares: { META: 0.8, GOOGLE: 0.2 }, budget: 60000 });
  });

  it("budget editor refuses an empty budget", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PlanCard plan={makePlan()} editing {...base} onChange={onChange} />);
    await user.clear(screen.getByLabelText(/Total budget/));
    expect(screen.getByText("Enter a valid budget")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Update plan/ })).toBeDisabled();
  });
});
