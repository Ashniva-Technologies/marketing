import { dashboardDocSchema } from "@ashniva/shared";
import { fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultWidget } from "./model";
import { useShortcuts } from "./shortcuts";
import { useEditor } from "./store";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

function Host({ onHelp = () => {} }: { onHelp?: () => void }) {
  useShortcuts(onHelp);
  return null;
}
const key = (k: string, o: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key: k, ...o });
const widgets = () => useEditor.getState().doc.pages.flatMap((p) => p.widgets);

beforeEach(() => {
  const w = { ...defaultWidget("scorecard", "ads", 0), id: "w1" };
  const doc = dashboardDocSchema.parse({ pages: [{ id: "a", title: "A", widgets: [w] }, { id: "b", title: "B", widgets: [] }] });
  useEditor.getState().init("d", doc, 1);
  useEditor.getState().select("w1");
});

describe("canvas keyboard", () => {
  it("moves one grid unit with arrows and says where it went", () => {
    render(<Host />);
    key("ArrowRight");
    key("ArrowDown");
    expect(widgets()[0]!.layout).toMatchObject({ x: 1, y: 1 });
    expect(useEditor.getState().announce).toMatch(/Moved to column 2, row 2/);
  });
  it("resizes with Shift+arrows, never below the minimum", () => {
    render(<Host />);
    key("ArrowRight", { shiftKey: true });
    expect(widgets()[0]!.layout.w).toBe(4);
    for (let i = 0; i < 10; i++) key("ArrowLeft", { shiftKey: true });
    expect(widgets()[0]!.layout.w).toBeGreaterThanOrEqual(2);
    expect(widgets()[0]!.layout.w).toBeLessThan(4);
  });
  it("deletes, and undo brings it back", () => {
    render(<Host />);
    key("Delete");
    expect(widgets()).toHaveLength(0);
    key("z", { ctrlKey: true });
    expect(widgets()).toHaveLength(1);
  });
  it("duplicates with Ctrl+D", () => {
    render(<Host />);
    key("d", { ctrlKey: true });
    expect(widgets()).toHaveLength(2);
  });
  it("copies on one page and pastes on another", () => {
    render(<Host />);
    key("c", { ctrlKey: true });
    useEditor.getState().setPage("b");
    key("v", { ctrlKey: true });
    expect(useEditor.getState().doc.pages[1]!.widgets).toHaveLength(1);
    expect(useEditor.getState().doc.pages[1]!.widgets[0]!.id).not.toBe("w1");
  });
  it("Escape deselects and ? opens the help", () => {
    const help = vi.fn();
    render(<Host onHelp={help} />);
    key("?");
    expect(help).toHaveBeenCalled();
    key("Escape");
    expect(useEditor.getState().selectedId).toBeNull();
  });
  it("ignores keys typed in a field", () => {
    render(<><Host /><input aria-label="x" /></>);
    const input = document.querySelector("input")!;
    fireEvent.keyDown(input, { key: "Delete" });
    expect(widgets()).toHaveLength(1);
  });
});
