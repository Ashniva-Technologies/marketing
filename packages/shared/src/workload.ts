/**
 * Team workload across the agency's workspaces: open and overdue tasks per member (task board), hours
 * logged (billing time log) against each member's weekly capacity, and the clients each one works on.
 * Hours, capacity and cost are for owners and admins only.
 */
import { z } from "zod";
import type { Role } from "./roles";

export const DEFAULT_WEEKLY_CAPACITY = 40;
export const WORKLOAD_WEEKS = [1, 2, 4, 8] as const;

export const workloadQuery = z.object({
  weeks: z.coerce
    .number()
    .int()
    .refine((v) => (WORKLOAD_WEEKS as readonly number[]).includes(v), "Pick 1, 2, 4 or 8 weeks")
    .default(1),
  /** Monday of the last week shown (YYYY-MM-DD); default this week */
  week: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export const capacitySchema = z.object({
  userId: z.string().min(1).max(40),
  weeklyHours: z.number().min(0, "Use 0 to 80 hours").max(80, "Use 0 to 80 hours"),
});

/** Monday (YYYY-MM-DD) of the week `day` falls in. */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** The days covered by `weeks` weeks ending with the week starting `monday`. */
export function workloadRange(monday: string, weeks: number): { from: string; to: string } {
  const start = new Date(`${monday}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 7 * (weeks - 1));
  const end = new Date(`${monday}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export type LoadLevel = "idle" | "light" | "healthy" | "busy" | "over";

/** How loaded someone is from hours vs capacity (when known) and open tasks. */
export function loadLevel(utilizationPct: number | null, openTasks: number, overdueTasks: number): LoadLevel {
  if (utilizationPct != null) {
    if (utilizationPct > 110) return "over";
    if (utilizationPct >= 90) return "busy";
    if (utilizationPct >= 50) return "healthy";
    if (utilizationPct > 0 || openTasks > 0) return "light";
    return "idle";
  }
  if (overdueTasks >= 3 || openTasks >= 20) return "over";
  if (openTasks >= 12) return "busy";
  if (openTasks >= 4) return "healthy";
  return openTasks > 0 ? "light" : "idle";
}

export const LOAD_LABEL: Record<LoadLevel, string> = { idle: "Free", light: "Light", healthy: "Healthy", busy: "Busy", over: "Overloaded" };

export interface WorkloadCellDTO {
  workspaceId: string;
  open: number;
  overdue: number;
  /** Null when the viewer can't see hours */
  hours: number | null;
}

export interface WorkloadMemberDTO {
  userId: string;
  name: string;
  email: string;
  role: Role;
  openTasks: number;
  overdueTasks: number;
  dueThisWeek: number;
  doneInRange: number;
  /** Workspaces they are assigned to (owners and admins: every workspace) */
  clients: number;
  /** Workspaces they actually had tasks or hours in during the range */
  activeClients: number;
  /** Owners and admins only (null otherwise) */
  hours: number | null;
  capacity: number | null;
  capacityIsDefault: boolean;
  utilizationPct: number | null;
  /** Hours × hourly cost when logged (client_billing:manage only) */
  cost: number | null;
  load: LoadLevel;
  cells: WorkloadCellDTO[];
  /** Hours per week, oldest first (owners and admins only) */
  weekly: { week: string; hours: number }[] | null;
}

export interface WorkloadDTO {
  range: { from: string; to: string; weeks: number; week: string };
  today: string;
  canSeeHours: boolean;
  canSeeCost: boolean;
  canEditCapacity: boolean;
  currency: string;
  workspaces: { id: string; name: string; openTasks: number; unassigned: number }[];
  members: WorkloadMemberDTO[];
  totals: { openTasks: number; overdueTasks: number; unassigned: number; hours: number | null; capacity: number | null };
}

export interface WorkloadTaskDTO {
  id: string;
  workspaceId: string;
  workspace: string;
  title: string;
  status: string;
  priority: string;
  dueAt: string | null;
  overdue: boolean;
  assigneeId: string | null;
}
