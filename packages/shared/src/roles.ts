export const ROLES = ["OWNER", "ADMIN", "MANAGER", "ANALYST", "CLIENT"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  OWNER: { label: "Owner", description: "Full access including billing and deleting the organization." },
  ADMIN: { label: "Admin", description: "Manage team, integrations, workspaces and all campaigns." },
  MANAGER: { label: "Manager", description: "Create and edit campaigns in assigned workspaces." },
  ANALYST: { label: "Analyst", description: "View data and build reports. Cannot change campaigns." },
  CLIENT: { label: "Client", description: "Read-only access to assigned workspaces." },
};

export type Permission =
  | "org:update"
  | "org:delete"
  | "billing:manage"
  | "members:manage"
  | "workspaces:manage"
  | "integrations:manage"
  | "campaigns:edit"
  | "data:view"
  | "audit:view"
  /** Download leads (names, emails, phones) as CSV. */
  | "leads:export"
  /** Move leads through the follow-up workflow (status) and write notes on them. */
  | "leads:manage"
  /** See and work the agency's task board and client approvals (never clients). */
  | "tasks:manage"
  /** Send items to clients for approval in the client portal. */
  | "approvals:send"
  /** Launch a campaign draft without the client's approval (audit-logged). */
  | "approvals:override"
  /** Client billing: invoices, fees, payments, team cost rates and profit per client (the agency billing its clients; not "billing:manage"). */
  | "client_billing:manage"
  /** Client health scores, feedback (NPS), the client-facing change log and meeting decks. */
  | "client_health:view"
  /** Build, edit and publish dashboards. */
  | "dashboards:edit"
  /** Share dashboards outside the app: public links, embeds and scheduled emails. */
  | "dashboards:share";

const PERMISSIONS: Record<Role, readonly Permission[]> = {
  OWNER: [
    "org:update",
    "org:delete",
    "billing:manage",
    "members:manage",
    "workspaces:manage",
    "integrations:manage",
    "campaigns:edit",
    "data:view",
    "audit:view",
    "leads:export",
    "leads:manage",
    "tasks:manage",
    "approvals:send",
    "approvals:override",
    "client_billing:manage",
    "client_health:view",
    "dashboards:edit",
    "dashboards:share",
  ],
  ADMIN: [
    "org:update",
    "members:manage",
    "workspaces:manage",
    "integrations:manage",
    "campaigns:edit",
    "data:view",
    "audit:view",
    "leads:export",
    "leads:manage",
    "tasks:manage",
    "approvals:send",
    "approvals:override",
    "client_billing:manage",
    "client_health:view",
    "dashboards:edit",
    "dashboards:share",
  ],
  MANAGER: ["campaigns:edit", "data:view", "leads:export", "leads:manage", "tasks:manage", "approvals:send", "client_health:view", "dashboards:edit", "dashboards:share"],
  ANALYST: ["data:view", "tasks:manage", "dashboards:edit"],
  CLIENT: ["data:view"],
};

export const can = (role: Role, permission: Permission) => PERMISSIONS[role].includes(permission);

/** Roles below ADMIN only see workspaces they are explicitly assigned to. */
export const hasAllWorkspaceAccess = (role: Role) => role === "OWNER" || role === "ADMIN";

/**
 * Whether `actor` may change the role of, or remove, a member with role `target`.
 * Nobody manages the owner; only the owner manages admins.
 */
export const canManageMember = (actor: Role, target: Role) =>
  target !== "OWNER" && (actor === "OWNER" || (actor === "ADMIN" && target !== "ADMIN"));
