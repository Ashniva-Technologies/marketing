import type { LeadDTO, LeadFollowUpDTO } from "@ashniva/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FollowUpsPanel, quickFollowUpTimes } from "./follow-ups";

let rows: LeadFollowUpDTO[] = [];
const schedule = vi.fn();
const finish = vi.fn();
vi.mock("@/lib/queries", () => ({
  useLeadFollowUps: () => ({ data: { followUps: rows } }),
  useFollowUpActions: () => ({ schedule: { mutate: schedule, isPending: false }, finish: { mutate: finish, isPending: false } }),
}));

const lead = (over: Partial<LeadDTO> = {}) => ({ id: "l1", status: "CONTACTED", ...over }) as LeadDTO;
const row = (over: Partial<LeadFollowUpDTO> = {}): LeadFollowUpDTO => ({ id: "f1", leadId: "l1", dueAt: "2026-12-05T10:00:00.000Z", note: "Send quote", assignedToId: null, assignedToName: null, doneAt: null, outcome: null, overdue: false, ...over });

beforeEach(() => {
  rows = [];
  schedule.mockReset();
  finish.mockReset();
});

describe("FollowUpsPanel", () => {
  it("shows an empty state and schedules a quick pick", async () => {
    render(<FollowUpsPanel workspaceId="w" lead={lead()} canManage timezone="Asia/Kolkata" />);
    expect(screen.getByText("Nothing scheduled.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Tomorrow 10:00" }));
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule.mock.calls[0]![0]).toMatchObject({ note: null });
  });

  it("marks an overdue follow-up and finishes it", async () => {
    rows = [row({ overdue: true })];
    render(<FollowUpsPanel workspaceId="w" lead={lead()} canManage timezone="Asia/Kolkata" />);
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mark done" }));
    expect(finish.mock.calls[0]![0]).toEqual({ id: "f1" });
  });

  it("offers no scheduler for a closed lead or a reader", () => {
    const { rerender } = render(<FollowUpsPanel workspaceId="w" lead={lead({ status: "LOST" })} canManage timezone="Asia/Kolkata" />);
    expect(screen.queryByRole("button", { name: "Schedule" })).not.toBeInTheDocument();
    rerender(<FollowUpsPanel workspaceId="w" lead={lead()} canManage={false} timezone="Asia/Kolkata" />);
    expect(screen.queryByRole("button", { name: "Schedule" })).not.toBeInTheDocument();
  });

  it("quick times are in the future and in order", () => {
    const now = new Date("2026-12-01T20:30:00");
    const t = quickFollowUpTimes(now).map((x) => x.at.getTime());
    expect(t.every((x) => x > now.getTime())).toBe(true);
    expect([...t].sort((a, b) => a - b)).toEqual(t);
  });
});
