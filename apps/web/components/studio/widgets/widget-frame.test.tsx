import type { StudioResult, StudioWidget } from "@ashniva/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UseQueryResult } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { DataContext, WidgetFrame, type DataHook } from "./widget-frame";
import { MetaProvider, ViewerFooter, WidgetToolsContext } from "./widget-tools";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const result = (over: Partial<StudioResult> = {}): StudioResult => ({
  columns: [
    { key: "campaign", label: "Campaign", kind: "dim", format: "text" },
    { key: "leads", label: "Leads", kind: "metric", format: "number" },
  ],
  rows: [["Diwali", 12], ["Holi", 7]],
  totals: null,
  compare: null,
  range: { from: "2026-11-01", to: "2026-11-30" },
  compareRange: null,
  page: null,
  fx: null,
  currency: "INR",
  asOf: "2026-12-01T10:00:00.000Z",
  truncated: false,
  ignoredControls: [],
  ...over,
});

const widget = { id: "w1", type: "bar", title: "Leads by campaign", layout: { x: 0, y: 0, w: 6, h: 6 }, query: { source: "leads", dims: [{ field: "campaign" }], metrics: ["leads"], filters: [], compare: false }, display: { orientation: "vertical", legend: false } } as unknown as StudioWidget;

function view(r: StudioResult, tools = { menu: true, csvUrl: (id: string) => `/csv/${id}`, editHref: (id: string) => `/edit?widget=${id}` }) {
  const useData: DataHook = () => ({ isPending: false, isError: false, data: r, isPlaceholderData: false, refetch: vi.fn() }) as unknown as UseQueryResult<StudioResult>;
  return render(
    <DataContext.Provider value={useData}>
      <WidgetToolsContext.Provider value={tools}>
        <MetaProvider>
          <div style={{ height: 300 }}><WidgetFrame widget={widget} /></div>
          <ViewerFooter />
        </MetaProvider>
      </WidgetToolsContext.Provider>
    </DataContext.Provider>,
  );
}

describe("widget menu", () => {
  it("opens from the keyboard with table, CSV, PNG and edit options", async () => {
    const user = userEvent.setup();
    view(result());
    const trigger = screen.getByRole("button", { name: "Options for Leads by campaign" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("menuitem", { name: /View as table/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Download CSV/ })).toHaveAttribute("href", "/csv/w1");
    expect(screen.getByRole("menuitem", { name: /Download PNG/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Edit widget/ })).toHaveAttribute("href", "/edit?widget=w1");
  });

  it("shows every row as a real table", async () => {
    const user = userEvent.setup();
    view(result());
    await user.click(screen.getByRole("button", { name: "Options for Leads by campaign" }));
    await user.click(await screen.findByRole("menuitem", { name: /View as table/ }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(dialog.querySelectorAll("th")).toHaveLength(2);
    expect(dialog).toHaveTextContent("Diwali");
  });

  it("is absent when the viewer has no tools (the editor canvas) and leaves out CSV and edit when there is no address", async () => {
    const user = userEvent.setup();
    const first = view(result(), { menu: false } as never);
    expect(screen.queryByRole("button", { name: /Options for/ })).toBeNull();
    first.unmount();
    view(result(), { menu: true } as never);
    await user.click(screen.getByRole("button", { name: "Options for Leads by campaign" }));
    expect(await screen.findByRole("menuitem", { name: /View as table/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Download CSV/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Edit widget/ })).toBeNull();
  });
});

describe("viewer chrome", () => {
  it("says which filter a widget could not apply", () => {
    view(result({ ignoredControls: ["platform"] }));
    expect(screen.getByRole("img", { name: "Platform filter not applied" })).toBeInTheDocument();
  });

  it("shows when the data was worked out and the currency note", async () => {
    view(result({ fx: { conversion: "converted", currency: "INR", from: ["USD"] } as StudioResult["fx"] }));
    await waitFor(() => expect(screen.getByText(/Data as of/)).toBeInTheDocument());
    expect(screen.getByText(/Converted to INR at daily ECB rates/)).toBeInTheDocument();
  });
});
