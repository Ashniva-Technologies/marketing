import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LostReasonDialog } from "./lost-reason-dialog";

const setup = (over: Partial<React.ComponentProps<typeof LostReasonDialog>> = {}) => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<LostReasonDialog open leadName="Asha Verma" onConfirm={onConfirm} onCancel={onCancel} {...over} />);
  return { onConfirm, onCancel };
};

describe("LostReasonDialog", () => {
  it("groups the 13 reasons by the area that owns them, and blocks saving until one is picked", async () => {
    const { onConfirm } = setup();
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    expect(screen.getByText("Pricing")).toBeInTheDocument();
    expect(screen.getByText("Operations")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Close as lost" });
    expect(save).toBeDisabled();
    await userEvent.click(screen.getByLabelText("Price too high"));
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(onConfirm).toHaveBeenCalledWith("PRICE_TOO_HIGH", null);
  });

  it("asks for remarks of at least 5 characters when the reason is Other", async () => {
    const { onConfirm } = setup();
    await userEvent.click(screen.getByLabelText("Other – mandatory remarks"));
    const save = screen.getByRole("button", { name: "Close as lost" });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Remarks/), "abc");
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Remarks/), "def");
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(onConfirm).toHaveBeenCalledWith("OTHER", "abcdef");
  });

  it("Cancel closes without saving", async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
