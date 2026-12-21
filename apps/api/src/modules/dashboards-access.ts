import type { Dashboard } from "@ashniva/db";
import type { Request } from "express";

/** Whether a restricted dashboard is open to this member. Clients are governed by what is published to the portal. */
export function mayOpen(req: Request, d: Pick<Dashboard, "restrictedTo" | "createdById">): boolean {
  const role = req.membership!.role;
  if (!d.restrictedTo?.length || role === "OWNER" || role === "ADMIN" || role === "CLIENT") return true;
  return d.createdById === req.userId || d.restrictedTo.includes(req.userId!);
}
