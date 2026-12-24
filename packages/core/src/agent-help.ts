/**
 * How-to answers about the app itself, so the agent can help with them for free from the first day.
 * Keep them in step with the screens; docs/TESTER-GUIDE.md walks through the same places.
 */
import type { Needs } from "./agent-app-map";

export interface HelpArticle {
  /** Who can do it; others are told to ask an owner or admin */
  needs?: Needs;
  /** Ways people ask it, in English and Hinglish. The first is English: it is the only one ever shown. */
  ask: string[];
  /** The answer, always in English whatever language the question was in */
  en: string;
}

export const HELP_ARTICLES: HelpArticle[] = [
  {
    needs: "integrations:manage",
    ask: ["How do I connect Meta ads account?", "Facebook ad account kaise jode?", "ad platform connect kaise kare", "integration kaise connect kare"],
    en: "Open Integrations in the sidebar and press Connect on the platform's card, then sign in there and allow access. Its ad accounts appear after the first sync.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I connect my CRM?", "CRM kaise connect kare?", "CRM se lead kaise laye"],
    en: "Open Integrations, go to CRM sync and connect your CRM. After it is connected, switches appear for sending leads, bringing back stages and bringing in new CRM leads.",
  },
  {
    ask: ["Why are Pinterest leads not coming?", "Google leads nahi aa rahi", "Pinterest lead kyu nahi aa rahi"],
    en: "Leads are synced automatically from Meta and from your CRM or website. Google Ads lead forms can be connected by webhook in Integrations (needs a plan with API access). Pinterest and other platforms don't send leads yet.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I create a new campaign?", "Naya campaign kaise banaye?", "naya campaign banana hai kaise", "campaign banana hai"],
    en: "Open Campaigns and press Create campaign to build a draft, or open AI Campaign Agent in the sidebar to describe what you want and review its plan before launch.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I pause a campaign?", "Campaign kaise band kare?", "campaign pause kaise kare"],
    en: "Open Campaigns, open the campaign and turn its Active switch off; turn it on again to resume. To pause several, select them in the list and press Pause.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I change a lead status?", "Lead ka status kaise badle?"],
    en: "Open Leads, open the lead and pick the new status (New, Contacted, Qualified, Won or Lost). You can also add a value and a note and assign an owner there.",
  },
  {
    needs: "data:view",
    ask: ["How do I create a report?", "Report kaise banaye?", "report download kaise kare"],
    en: "Open Reports and create a new report. From the report you can download PDF or CSV, set a schedule and copy a share link.",
  },
  {
    needs: "dashboards:edit",
    ask: ["How do I create a dashboard?", "Dashboard kaise banaye?"],
    en: "Open Dashboards, press New dashboard and pick a template. Dashboards need the Growth or Agency plan.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I create a rule to pause ads automatically?", "Automation rule kaise banaye?", "rule kaise banaye"],
    en: "Open Automations and create a new rule, for example pause a campaign when cost per lead goes above your limit. Turn on ask first if you want to approve each change.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I set a spend limit?", "Budget limit kaise set kare?", "monthly spend limit kaise lagaye"],
    en: "Open Spend & billing and set a monthly limit. You get a warning when spend comes close to it.",
  },
  {
    needs: "members:manage",
    ask: ["How do I add a team member?", "Team member kaise jode?", "member invite kaise kare"],
    en: "Go to Settings → Team and invite them by email, then choose their role (Owner, Admin, Manager, Analyst or Client). Settings is at the bottom of the sidebar.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I create a new workspace?", "Naya workspace kaise banaye?"],
    en: "Go to Settings → Workspaces and create it. Switch between workspaces from the switcher at the top left.",
  },
  {
    ask: ["How do I turn on phone notifications?", "Phone par notification kaise on kare?", "notification nahi aa rahi"],
    en: "Go to Settings → Notifications, turn on push on that phone or browser, allow it when the browser asks, and pick which alerts you want.",
  },
  {
    ask: ["I forgot my password", "Password bhool gaya", "password reset kaise kare"],
    en: "On the login page press Forgot password and follow the email link to set a new one.",
  },
  {
    needs: "billing:manage",
    ask: ["How do I buy AI tokens?", "AI token kaise kharide?"],
    en: "Go to Settings → AI tokens to see your balance and buy a token pack. Only an owner can buy.",
  },
  {
    needs: "org:update",
    ask: ["How do I change logo and colours?", "Logo kaise badle?", "branding kaise kare"],
    en: "Go to Settings → Branding and upload your logo and colours. They appear on client reports and the client portal.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I make a landing page?", "Landing page kaise banaye?"],
    en: "Open landing pages, edit the text in the builder and publish it. Leads from its form appear in Leads.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I make a QR code or short link?", "QR code kaise banaye?", "UTM link kaise banaye"],
    en: "Open Links & QR codes, create the link, then copy the short link or download the QR code. Clicks are counted there.",
  },
];
