import nodemailer from "nodemailer";
import { BRAND } from "@/lib/brand";

// Sends email through the SMTP mailbox set in the environment
// (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM).
// Without those settings, emails are written to the server log instead.
export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendMail(to: string, subject: string, text: string, opts: { replyTo?: string; fromName?: string } = {}): Promise<boolean> {
  if (!mailConfigured()) {
    if (process.env.NODE_ENV !== "production") console.log(`[mail not configured] to=${to} subject=${subject}\n${text}`);
    else console.warn(`[mail not configured] email to ${to} (${subject}) was not sent`);
    return false;
  }
  const port = Number(process.env.SMTP_PORT || 465);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const address = process.env.MAIL_FROM || process.env.SMTP_USER || "";
  // Show the product name as the sender unless MAIL_FROM already has one ("Name <addr>").
  const from = address.includes("<") ? address : { name: opts.fromName ? `${opts.fromName} via ${BRAND.name}` : BRAND.name, address };
  await transport.sendMail({ from, to, subject, text, ...(opts.replyTo ? { replyTo: opts.replyTo } : {}) });
  return true;
}

export function appUrl(path: string) {
  const base = (process.env.APP_URL || "https://suite.sommercraft.biz").replace(/\/$/, "");
  return `${base}${path}`;
}
