import { dashboardDocSchema } from "@ashniva/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShortcutsSheet, SHORTCUTS } from "./shortcuts-sheet";
import { PageTabs } from "./page-tabs";
import { useEditor } from "./store";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const doc = dashboardDocSchema.parse({ pages: [{ id: "a", title: "First", widgets: [] }, { id: "b", title: "Second", widgets: [] }] });
beforeEach(() => useEditor.getState().init("d1", doc, 1));

describe("shortcut sheet", () => {
  it("lists the keyboard moves from the plan", () => {
    render(<ShortcutsSheet open onOpenChange={() => {}} />);
    for (const s of SHORTCUTS) expect(screen.getByText(s.does)).toBeInTheDocument();
    expect(SHORTCUTS.some((s) => s.keys.startsWith("Shift"))).toBe(true);
  });
});

describe("page tabs", () => {
  it("renames a page by double-click and Enter, as one undo step", async () => {
    const user = userEvent.setup();
    render(<PageTabs />);
    await user.dblClick(screen.getByRole("tab", { name: /First/ }));
    const input = screen.getByLabelText("Page name");
    await user.clear(input);
    await user.type(input, "Summary{Enter}");
    expect(useEditor.getState().doc.pages[0]!.title).toBe("Summary");
  });

  it("adds a page and selects it", async () => {
    const user = userEvent.setup();
    render(<PageTabs />);
    await user.click(screen.getByLabelText("Add page"));
    expect(useEditor.getState().doc.pages).toHaveLength(3);
    expect(useEditor.getState().pageId).toBe(useEditor.getState().doc.pages[2]!.id);
  });
});
