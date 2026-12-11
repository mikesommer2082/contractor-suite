import nodemailer from "nodemailer";

// Sends email through the SMTP mailbox set in the environment
// (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM).
// Without those settings, emails are written to the server log instead.
export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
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
  await transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text });
  return true;
}

export function appUrl(path: string) {
  const base = (process.env.APP_URL || "https://suite.sommercraft.biz").replace(/\/$/, "");
  return `${base}${path}`;
}
