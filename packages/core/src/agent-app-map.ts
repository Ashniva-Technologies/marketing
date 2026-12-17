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
  hi: string;
  needs?: Needs;
}

export const SCREENS: Screen[] = [
  { name: "Overview", what: "spend, conversion value, ROAS, conversions, CPA, CTR, CPC and impressions for a date range", hi: "chune hue dates ka spend, conversion value, ROAS, conversions, CPA, CTR, CPC aur impressions" },
  { name: "Site analytics", what: "website visitors, funnels, clicks, forms, recordings and which ads brought leads", hi: "website visitors, funnels, clicks, forms, recordings aur kis ad se lead aayi", needs: "data:view" },
  { name: "Dashboards", what: "your own dashboards with charts and widgets (Growth or Agency plan)", hi: "apne charts wale dashboards (Growth ya Agency plan)", needs: "data:view" },
  { name: "Reports", what: "performance reports with PDF, CSV, schedules and share links", hi: "performance reports, PDF, CSV, schedule aur share link" },
  { name: "LTV & true ROAS", what: "customer value and real return on ad spend from store data", hi: "store data se customer value aur asli ROAS", needs: "data:view" },
  { name: "Creative insights", what: "which creatives and tags work, and competitor ads", hi: "kaunse creative kaam kar rahe hain aur competitor ads", needs: "data:view" },
  { name: "Offline sales", what: "upload sales that happened off the website", hi: "website ke bahar hui sales upload karna", needs: "data:view" },
  { name: "Alerts", what: "warnings about spend, delivery, sync and website problems", hi: "spend, delivery, sync aur website ki warnings" },
  { name: "Campaigns", what: "all campaigns with status, budget and results", hi: "saare campaigns, status, budget aur results" },
  { name: "AI Campaign Agent", what: "describe what you want and get a campaign plan to review and launch", hi: "batao kya chahiye, campaign plan banta hai jise check karke launch karte hain", needs: "campaigns:edit" },
  { name: "Ad formats", what: "previews of every ad format", hi: "har ad format ka preview", needs: "campaigns:edit" },
  { name: "Leads", what: "every lead with status, owner, score, calls and WhatsApp", hi: "har lead, status, owner, score, calls aur WhatsApp" },
  { name: "Landing pages", what: "build and publish pages whose forms create leads", hi: "landing page banana aur publish karna, form se lead aati hai", needs: "data:view" },
  { name: "Links & QR codes", what: "UTM links, short links and QR codes with click counts", hi: "UTM link, short link, QR code aur clicks", needs: "data:view" },
  { name: "Conversions", what: "whether lead stages and website events reach the ad platforms", hi: "lead stages aur website events ad platforms tak pahunch rahe hain ya nahi" },
  { name: "Creatives", what: "your image library with tags and tired-ad warnings", hi: "images ki library, tags aur thake hue ads" },
  { name: "Spend & billing", what: "ad spend against monthly limits", hi: "ad kharcha aur monthly limit" },
  { name: "Automations", what: "rules that pause or change campaigns, and the budget optimizer", hi: "campaign pause ya badalne wale rules aur budget optimizer" },
  { name: "Client onboarding", what: "collect a new client's details and access", hi: "naye client ki details aur access lena", needs: "workspaces:manage" },
  { name: "Tasks", what: "the agency's task board", hi: "agency ka task board", needs: "tasks:manage" },
  { name: "Client approvals", what: "send work to the client for approval", hi: "client se approval lena", needs: "tasks:manage" },
  { name: "Client billing", what: "invoices and payments from your clients", hi: "clients ke invoices aur payments", needs: "client_billing:manage" },
  { name: "Time log", what: "hours spent per client", hi: "har client par laga time", needs: "campaigns:edit" },
  { name: "Client health", what: "client health scores and feedback", hi: "client health score aur feedback", needs: "client_health:view" },
  { name: "What we changed", what: "change log the client can see", hi: "client ko dikhne wala change log", needs: "tasks:manage" },
  { name: "Meeting decks", what: "generated decks for client meetings", hi: "client meeting ke decks", needs: "client_health:view" },
  { name: "Media plan", what: "planned budget and pacing", hi: "budget plan aur pacing", needs: "data:view" },
  { name: "Playbooks", what: "reusable campaign plans", hi: "dobara use hone wale campaign plans", needs: "workspaces:manage" },
  { name: "Team workload", what: "who is working on what", hi: "kiske paas kitna kaam hai", needs: "tasks:manage" },
  { name: "Integrations", what: "connect ad platforms, CRM and other tools", hi: "ad platforms, CRM aur baaki tools jodna", needs: "integrations:manage" },
  { name: "Activity log", what: "who changed what", hi: "kisne kya badla", needs: "audit:view" },
  { name: "Settings → Team", what: "invite members and set roles", hi: "members invite karna aur role dena", needs: "members:manage" },
  { name: "Settings → Branding", what: "logo and colours for reports and the client portal", hi: "reports aur portal ka logo aur rang", needs: "org:update" },
  { name: "Settings → Client portal", what: "the portal your clients sign in to", hi: "clients ka login portal", needs: "org:update" },
  { name: "Settings → Developer API", what: "API keys for your own tools", hi: "apne tools ke liye API keys", needs: "org:update" },
  { name: "Settings → Plan & billing", what: "your plan and payments", hi: "aapka plan aur payment", needs: "billing:manage" },
  { name: "Settings → AI tokens", what: "AI token balance and what Ask AI remembers", hi: "AI token balance aur Ask AI ki memory", needs: "team" },
  { name: "Settings → Notifications", what: "which alerts you get by email and phone", hi: "email aur phone par kaunse alert chahiye" },
];

/** Who to ask when someone's role can't do a thing. */
export const notForYou = (role: Role, hinglish: boolean) =>
  hinglish
    ? `Ye aapke role (${ROLE_INFO[role].label}) me available nahi hai. Apni organization ke Owner ya Admin se baat karo.`
    : `Your role (${ROLE_INFO[role].label}) can't do this. Ask your organization's owner or an admin.`;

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
