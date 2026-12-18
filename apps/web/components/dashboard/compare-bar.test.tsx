import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/test-utils";
import { useDateRangeStore } from "@/lib/date-range";
import { CompareBar } from "./compare-bar";

afterEach(() => useDateRangeStore.setState({ hydrated: false, preset: "30d", custom: null, compare: "previous" }));

describe("CompareBar", () => {
  it("picks a period with one tap and shows what it is compared with", async () => {
    const { user } = renderWithProviders(<CompareBar />);
    await user.click(screen.getByRole("button", { name: "Last week" }));
    expect(useDateRangeStore.getState().preset).toBe("last_week");
    expect(screen.getByRole("button", { name: "Last week" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("combobox", { name: "Compare with" })).toHaveTextContent("Previous period");
  });

  it("switches to the same dates last year and can turn the comparison off", async () => {
    const { user } = renderWithProviders(<CompareBar />);
    await user.click(screen.getByRole("combobox", { name: "Compare with" }));
    await user.click(await screen.findByRole("option", { name: "Same dates last year" }));
    expect(useDateRangeStore.getState().compare).toBe("year");
    await user.click(screen.getByRole("combobox", { name: "Compare with" }));
    await user.click(await screen.findByRole("option", { name: "No comparison" }));
    expect(useDateRangeStore.getState().compare).toBe("none");
  });

  it("filters by platform, only when the workspace has more than one", async () => {
    const onChange = vi.fn();
    const { user, unmount } = renderWithProviders(<CompareBar platforms={["META"]} onPlatformChange={onChange} />);
    expect(screen.queryByRole("combobox", { name: "Platform" })).toBeNull();
    unmount();
    const again = renderWithProviders(<CompareBar platforms={["GOOGLE", "META"]} onPlatformChange={onChange} />);
    await again.user.click(screen.getByRole("combobox", { name: "Platform" }));
    await again.user.click(await screen.findByRole("option", { name: "Meta Ads" }));
    expect(onChange).toHaveBeenCalledWith("META");
    void user;
  });
});
