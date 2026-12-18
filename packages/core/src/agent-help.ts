/**
 * How-to answers about the app itself, so the agent can help with them for free from the first day.
 * Keep them in step with the screens; docs/TESTER-GUIDE.md walks through the same places.
 */
import type { Needs } from "./agent-app-map";

export interface HelpArticle {
  /** Who can do it; others are told to ask an owner or admin */
  needs?: Needs;
  /** Ways people ask it */
  ask: string[];
  en: string;
  hi: string;
}

export const HELP_ARTICLES: HelpArticle[] = [
  {
    needs: "integrations:manage",
    ask: ["How do I connect Meta ads account?", "Facebook ad account kaise jode?", "ad platform connect kaise kare", "integration kaise connect kare"],
    en: "Open Integrations in the sidebar and press Connect on the platform's card, then sign in there and allow access. Its ad accounts appear after the first sync.",
    hi: "Sidebar me Integrations kholo aur us platform ke card par Connect dabao, phir wahan login karke access allow karo. Pehli sync ke baad ad accounts dikhne lagte hain.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I connect my CRM?", "CRM kaise connect kare?", "CRM se lead kaise laye"],
    en: "Open Integrations, go to CRM sync and connect your CRM. After it is connected, switches appear for sending leads, bringing back stages and bringing in new CRM leads.",
    hi: "Integrations me CRM sync par jao aur apna CRM connect karo. Connect hone ke baad switches aate hain: leads bhejna, stages wapas lana, aur CRM ki nayi leads andar lana.",
  },
  {
    ask: ["Why are Pinterest leads not coming?", "Google leads nahi aa rahi", "Pinterest lead kyu nahi aa rahi"],
    en: "Leads are synced automatically from Meta and from your CRM or website. Google Ads lead forms can be connected by webhook in Integrations (needs a plan with API access). Pinterest and other platforms don't send leads yet.",
    hi: "Leads apne aap Meta aur aapke CRM/website se aati hain. Google Ads lead forms ko Integrations me webhook se jod sakte ho (API wale plan me). Pinterest waghera se leads abhi nahi aati.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I create a new campaign?", "Naya campaign kaise banaye?", "naya campaign banana hai kaise", "campaign banana hai"],
    en: "Open Campaigns and press Create campaign to build a draft, or open AI Campaign Agent in the sidebar to describe what you want and review its plan before launch.",
    hi: "Campaigns kholkar Create campaign dabao aur draft banao, ya sidebar me AI Campaign Agent kholkar batao kya chahiye aur launch se pehle uska plan check karo.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I pause a campaign?", "Campaign kaise band kare?", "campaign pause kaise kare"],
    en: "Open Campaigns, open the campaign and turn its Active switch off; turn it on again to resume. To pause several, select them in the list and press Pause.",
    hi: "Campaigns me campaign kholkar Active switch band karo; dobara chalu karne ke liye on karo. Kai campaigns ek saath rokne hon to list me select karke Pause dabao.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I change a lead status?", "Lead ka status kaise badle?"],
    en: "Open Leads, open the lead and pick the new status (New, Contacted, Qualified, Won or Lost). You can also add a value and a note and assign an owner there.",
    hi: "Leads me lead kholo aur naya status chuno (New, Contacted, Qualified, Won, Lost). Wahin value, note aur owner bhi set kar sakte ho.",
  },
  {
    needs: "data:view",
    ask: ["How do I create a report?", "Report kaise banaye?", "report download kaise kare"],
    en: "Open Reports and create a new report. From the report you can download PDF or CSV, set a schedule and copy a share link.",
    hi: "Reports kholkar naya report banao. Report se PDF ya CSV download, schedule aur share link mil jaata hai.",
  },
  {
    needs: "dashboards:edit",
    ask: ["How do I create a dashboard?", "Dashboard kaise banaye?"],
    en: "Open Dashboards, press New dashboard and pick a template. Dashboards need the Growth or Agency plan.",
    hi: "Sidebar me Dashboards kholo, New dashboard dabao aur template chuno. Ye Growth ya Agency plan me hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I create a rule to pause ads automatically?", "Automation rule kaise banaye?", "rule kaise banaye"],
    en: "Open Automations and create a new rule, for example pause a campaign when cost per lead goes above your limit. Turn on ask first if you want to approve each change.",
    hi: "Automations me naya rule banao, jaise CPL limit se upar jaye to campaign pause ho. Har badlav pehle approve karna ho to ask first on rakho.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I set a spend limit?", "Budget limit kaise set kare?", "monthly spend limit kaise lagaye"],
    en: "Open Spend & billing and set a monthly limit. You get a warning when spend comes close to it.",
    hi: "Spend & billing me monthly limit set karo. Spend limit ke paas aane par warning aati hai.",
  },
  {
    needs: "members:manage",
    ask: ["How do I add a team member?", "Team member kaise jode?", "member invite kaise kare"],
    en: "Go to Settings → Team and invite them by email, then choose their role (Owner, Admin, Manager, Analyst or Client). Settings is at the bottom of the sidebar.",
    hi: "Settings → Team me email se invite karo aur role chuno (Owner, Admin, Manager, Analyst, Client). Settings sidebar ke neeche hai.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I create a new workspace?", "Naya workspace kaise banaye?"],
    en: "Go to Settings → Workspaces and create it. Switch between workspaces from the switcher at the top left.",
    hi: "Settings → Workspaces me naya banao. Upar-left switcher se workspace badlo.",
  },
  {
    ask: ["How do I turn on phone notifications?", "Phone par notification kaise on kare?", "notification nahi aa rahi"],
    en: "Go to Settings → Notifications, turn on push on that phone or browser, allow it when the browser asks, and pick which alerts you want.",
    hi: "Settings → Notifications me us phone/browser par push on karo, browser pooche to Allow karo, aur chuno kaunse alert chahiye.",
  },
  {
    ask: ["I forgot my password", "Password bhool gaya", "password reset kaise kare"],
    en: "On the login page press Forgot password and follow the email link.",
    hi: "Login page par Forgot password dabao aur email me aaye link se naya password banao.",
  },
  {
    needs: "billing:manage",
    ask: ["How do I buy AI tokens?", "AI token kaise kharide?"],
    en: "Go to Settings → AI tokens to see your balance and buy a token pack. Only an owner can buy.",
    hi: "Settings → AI tokens me balance dikhta hai aur wahin se token pack kharid sakte ho. Sirf owner kharid sakta hai.",
  },
  {
    needs: "org:update",
    ask: ["How do I change logo and colours?", "Logo kaise badle?", "branding kaise kare"],
    en: "Go to Settings → Branding and upload your logo and colours. They appear on client reports and the client portal.",
    hi: "Settings → Branding me logo aur rang badlo. Ye client reports aur portal me dikhte hain.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I make a landing page?", "Landing page kaise banaye?"],
    en: "Open landing pages, edit the text in the builder and publish it. Leads from its form appear in Leads.",
    hi: "Landing pages me page kholkar builder me text badlo aur publish karo. Form bharne wali lead Leads me aa jaati hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I make a QR code or short link?", "QR code kaise banaye?", "UTM link kaise banaye"],
    en: "Open Links & QR codes, create the link, then copy the short link or download the QR code. Clicks are counted there.",
    hi: "Links & QR codes me link banao, phir short link copy karo ya QR download karo. Clicks wahin ginte hain.",
  },
];

/** Hinglish questions get the Hinglish answer. */
export const isHinglish = (q: string) => /\b(kaise|kese|kya|kyu|kyun|kyon|hai|h|nahi|ni|kare|karu|banaye|jode|mujhe|muje|chahiye|kaha|kahan|se|ko|me|ka|ki)\b/i.test(q);
