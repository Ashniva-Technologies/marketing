import { BRAND, emailProvider } from "@ashniva/shared";
import nodemailer, { type Transporter } from "nodemailer";

/** Escape user-provided text before placing it in email HTML. */
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface Mail {
  to: string | string[];
  subject: string;
  heading: string;
  /** Trusted HTML; escape any user input with `esc`. */
  body: string;
  cta?: { label: string; url: string };
  attachments?: { filename: string; content: Buffer }[];
  /** White-label overrides for client-facing mail */
  brand?: { name: string; color?: string | null; logoUrl?: string | null };
  /** Sender display name (the address stays EMAIL_FROM's), e.g. an agency's client portal */
  fromName?: string;
}

function render({ heading, body, cta, brand }: Mail) {
  const color = brand?.color || "#3b5bdb";
  const name = esc(brand?.name ?? BRAND.name);
  const logo = brand?.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" alt="${name}" style="max-height:32px;max-width:160px">`
    : `<div style="font-weight:700;font-size:16px;color:#1c2333">${name}</div>`;
  const button = cta
    ? `<p style="margin:28px 0"><a href="${esc(cta.url)}" style="background:${color};color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${esc(cta.label)}</a></p>
       <p style="color:#868e96;font-size:12px">Or paste this link into your browser:<br>${esc(cta.url)}</p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:Inter,Segoe UI,Arial,sans-serif">
  <div style="max-width:560px;margin:40px auto;background:#fff;border:1px solid #e9ecef;border-radius:12px;padding:36px">
    <div style="margin-bottom:28px">${logo}</div>
    <h1 style="font-size:20px;color:#1c2333;margin:0 0 12px">${heading}</h1>
    <div style="color:#495057;font-size:14px;line-height:1.6">${body}</div>
    ${button}
  </div>
  <p style="text-align:center;color:#adb5bd;font-size:12px">${brand ? name : `© ${new Date().getFullYear()} ${BRAND.company}`}</p>
</body></html>`;
}

export interface OutgoingEmail {
  to: string[];
  subject: string;
  html: string;
  attachments?: { filename: string; content: Buffer }[];
  fromName?: string;
}

const defaultFrom = () => process.env.EMAIL_FROM || `${BRAND.name} <no-reply@ashniva.com>`;

/** EMAIL_FROM, or the same address under another display name (quotes and line breaks dropped). */
export function fromHeader(name?: string | null): string {
  const from = defaultFrom();
  const clean = name?.replace(/["\\<>\r\n]/g, "").trim();
  if (!clean) return from;
  const address = from.match(/<([^>]+)>/)?.[1] ?? from.trim();
  return `"${clean}" <${address}>`;
}

let smtp: { key: string; transport: Transporter } | null = null;

/** One SMTP connection pool, rebuilt when the admin console changes the settings. */
function smtpTransport(): Transporter {
  const port = Number(process.env.SMTP_PORT || 587);
  const key = [process.env.SMTP_HOST, port, process.env.SMTP_USER, process.env.SMTP_PASSWORD].join("|");
  if (smtp?.key !== key) {
    smtp?.transport.close();
    smtp = {
      key,
      transport: nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        // 465 is SSL from the first byte; 587 and 25 upgrade with STARTTLS.
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
        pool: true,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      }),
    };
  }
  return smtp.transport;
}

/** Checks the SMTP login without sending anything; throws with the server's answer. */
export async function verifySmtp() {
  await smtpTransport().verify();
}

/**
 * Sends one email with SMTP or Resend, whichever is configured (admin console
 * or .env). Returns false when neither is, so callers can log the email instead.
 */
export async function deliverEmail(mail: OutgoingEmail): Promise<boolean> {
  const provider = emailProvider(process.env);
  if (!provider) return false;
  if (provider === "SMTP") {
    await smtpTransport().sendMail({
      from: fromHeader(mail.fromName),
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      attachments: mail.attachments?.map((a) => ({ filename: a.filename, content: a.content })),
    });
    return true;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromHeader(mail.fromName),
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      attachments: mail.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Email send failed (${res.status}): ${await res.text()}`);
  return true;
}

/** Sends through SMTP or Resend when configured; otherwise logs the email (development). */
export async function sendMail(mail: Mail): Promise<void> {
  const to = Array.isArray(mail.to) ? mail.to : [mail.to];
  // One message each, so recipients don't see each other's addresses. One bad address doesn't stop the rest.
  const html = render(mail);
  const results = await Promise.allSettled(to.map((r) => deliverEmail({ to: [r], subject: mail.subject, html, attachments: mail.attachments, fromName: mail.fromName })));
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  if (results.some((r) => r.status === "fulfilled" && !r.value)) {
    console.info(
      `📧 [email not sent: no SMTP or Resend configured] to=${to.join(",")} subject="${mail.subject}"${mail.cta ? ` link=${mail.cta.url}` : ""}${
        mail.attachments?.length ? ` attachments=${mail.attachments.map((a) => a.filename).join(",")}` : ""
      }`,
    );
  }
}
