/**
 * Every screen of the app and who can open it, so the agent answers each person for their own role.
 * Keep in step with the sidebar (app-sidebar.tsx) and the settings tabs (settings/layout.tsx).
 */
import { ROLE_INFO, can, type Permission, type Role } from "@ashniva/shared";

/** A permission, or "team" for anyone who isn't a client. */
export type Needs = Permission | "team";

export const allowed = (role: Role, needs?: Needs) => !needs || (needs === "team" ? role !== "CLIENT" : can(role, needs));

export interface Screen {
  name: string;
  what: string;
  needs?: Needs;
}

export const SCREENS: Screen[] = [
  { name: "Overview", what: "spend, conversion value, ROAS, conversions, CPA, CTR, CPC and impressions for a date range" },
  { name: "Site analytics", what: "website visitors, funnels, clicks, forms, recordings and which ads brought leads", needs: "data:view" },
  { name: "Dashboards", what: "your own dashboards with charts and widgets (Growth or Agency plan)", needs: "data:view" },
  { name: "Reports", what: "performance reports with PDF, CSV, schedules and share links" },
  { name: "LTV & true ROAS", what: "customer value and real return on ad spend from store data", needs: "data:view" },
  { name: "Creative insights", what: "which creatives and tags work, and competitor ads", needs: "data:view" },
  { name: "Offline sales", what: "upload sales that happened off the website", needs: "data:view" },
  { name: "Alerts", what: "warnings about spend, delivery, sync and website problems" },
  { name: "Campaigns", what: "all campaigns with status, budget and results" },
  { name: "AI Campaign Agent", what: "describe what you want and get a campaign plan to review and launch", needs: "campaigns:edit" },
  { name: "Ad formats", what: "previews of every ad format", needs: "campaigns:edit" },
  { name: "Leads", what: "every lead with status, owner, score, calls and WhatsApp" },
  { name: "Landing pages", what: "build and publish pages whose forms create leads", needs: "data:view" },
  { name: "Links & QR codes", what: "UTM links, short links and QR codes with click counts", needs: "data:view" },
  { name: "Conversions", what: "whether lead stages and website events reach the ad platforms" },
  { name: "Creatives", what: "your image library with tags and tired-ad warnings" },
  { name: "Spend & billing", what: "ad spend against monthly limits" },
  { name: "Automations", what: "rules that pause or change campaigns, and the budget optimizer" },
  { name: "Client onboarding", what: "collect a new client's details and access", needs: "workspaces:manage" },
  { name: "Tasks", what: "the agency's task board", needs: "tasks:manage" },
  { name: "Client approvals", what: "send work to the client for approval", needs: "tasks:manage" },
  { name: "Client billing", what: "invoices and payments from your clients", needs: "client_billing:manage" },
  { name: "Time log", what: "hours spent per client", needs: "campaigns:edit" },
  { name: "Client health", what: "client health scores and feedback", needs: "client_health:view" },
  { name: "What we changed", what: "change log the client can see", needs: "tasks:manage" },
  { name: "Meeting decks", what: "generated decks for client meetings", needs: "client_health:view" },
  { name: "Media plan", what: "planned budget and pacing", needs: "data:view" },
  { name: "Playbooks", what: "reusable campaign plans", needs: "workspaces:manage" },
  { name: "Team workload", what: "who is working on what", needs: "tasks:manage" },
  { name: "Integrations", what: "connect ad platforms, CRM and other tools", needs: "integrations:manage" },
  { name: "Activity log", what: "who changed what", needs: "audit:view" },
  { name: "Settings → Team", what: "invite members and set roles", needs: "members:manage" },
  { name: "Settings → Branding", what: "logo and colours for reports and the client portal", needs: "org:update" },
  { name: "Settings → Client portal", what: "the portal your clients sign in to", needs: "org:update" },
  { name: "Settings → Developer API", what: "API keys for your own tools", needs: "org:update" },
  { name: "Settings → Plan & billing", what: "your plan and payments", needs: "billing:manage" },
  { name: "Settings → AI tokens", what: "AI token balance and what Ask AI remembers", needs: "team" },
  { name: "Settings → Notifications", what: "which alerts you get by email and phone" },
];

/** Who to ask when someone's role can't do a thing. */
export const notForYou = (role: Role) =>
  `Your role (${ROLE_INFO[role].label}) can't do this. Ask your organization's owner or an admin.`;

/** The part of the map the AI gets: only what this person can open, and names of what they can't. */
export function appMapFor(role: Role): string {
  const mine = SCREENS.filter((s) => allowed(role, s.needs));
  const others = SCREENS.filter((s) => !allowed(role, s.needs));
  return [
    `The person's role is ${ROLE_INFO[role].label}: ${ROLE_INFO[role].description}`,
    `Screens they can open: ${mine.map((s) => `${s.name} (${s.what})`).join("; ")}.`,
    others.length
      ? `Screens they cannot open: ${others.map((s) => s.name).join(", ")}. If they ask about these, say their role doesn't include it and to ask an owner or admin; give no steps.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
