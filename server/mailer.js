/**
 * Outgoing email.
 *
 * Set SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS (see .env.example) and
 * messages are sent through that mail server. Any provider with SMTP works —
 * Gmail with an app password, Brevo, Resend, Mailgun, SES…
 *
 * With no SMTP_HOST, nothing can be sent: the message is printed to this
 * server's console instead, so sign-up can still be tried out locally. The
 * code is never returned to the browser.
 */
import nodemailer from "nodemailer";
import { config } from "./config.js";

let smtp = null;
let injected = null;

/** Tests inject a transport so no real mail leaves the machine. */
export function setMailTransport(transport) {
  injected = transport;
}

/** "email" when messages are really sent, "console" when they are only printed. */
export const mailDelivery = () => (injected || config.smtp.host ? "email" : "console");

function transport() {
  if (injected) return injected;
  if (!config.smtp.host) return null;
  if (!smtp) {
    smtp = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return smtp;
}

const fromAddress = () =>
  config.mailFrom ||
  (config.smtp.user.includes("@")
    ? `${config.businessName} <${config.smtp.user}>`
    : `${config.businessName} <no-reply@localhost>`);

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Subject, plain-text and HTML bodies for the verification email. */
export function buildVerificationEmail({ name, code, minutes }) {
  const shop = config.businessName;
  const subject = `${code} is your ${shop} verification code`;

  const text = [
    `Hi ${name},`,
    "",
    `Your ${shop} verification code is:`,
    "",
    `    ${code}`,
    "",
    `Enter it on the sign-up screen to finish creating your account.`,
    `The code works for ${minutes} minutes, and only in the browser where you signed up.`,
    "",
    `If you did not try to create a ${shop} account, you can ignore this email — no account will be created.`,
    "",
    `— ${shop}`,
  ].join("\n");

  const digits = code
    .split("")
    .map(
      (digit) =>
        `<td style="width:44px;height:56px;background:#07060c;border:1px solid #3b2a6b;border-radius:10px;font-family:'Courier New',Courier,monospace;font-size:26px;font-weight:bold;color:#ffffff;text-align:center;">${digit}</td>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#07060c;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#07060c;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#120e1f;border:1px solid #2b2445;border-radius:20px;">
<tr><td style="padding:28px 28px 4px;font-family:Arial,Helvetica,sans-serif;">
<div style="font-size:12px;letter-spacing:3px;color:#5ef2ff;text-transform:uppercase;">${escapeHtml(shop)}</div>
<h1 style="margin:10px 0 0;font-size:22px;line-height:1.25;color:#ffffff;">Verify your email</h1>
<p style="margin:12px 0 0;font-size:15px;line-height:1.6;color:#c9c3dc;">Hi ${escapeHtml(name)}, enter this code on the sign-up screen to finish creating your account.</p>
</td></tr>
<tr><td align="center" style="padding:22px 20px;">
<table role="presentation" cellpadding="0" cellspacing="6"><tr>${digits}</tr></table>
</td></tr>
<tr><td style="padding:0 28px 28px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#8d86a6;">
The code works for ${minutes} minutes, and only in the browser where you signed up.<br><br>
If you did not try to create a ${escapeHtml(shop)} account, you can ignore this email &mdash; no account will be created.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html };
}

/** Sends the verification code. Resolves to how it was delivered; rejects if SMTP fails. */
export async function sendVerificationEmail({ to, name, code }) {
  const message = buildVerificationEmail({ name, code, minutes: config.verifyCodeMinutes });
  const active = transport();

  if (!active) {
    console.log(
      [
        "",
        "  [mail] SMTP is not configured, so this email was NOT sent.",
        `  To      : ${to}`,
        `  Subject : ${message.subject}`,
        `  Code    : ${code}`,
        "  Set SMTP_HOST, SMTP_USER and SMTP_PASS in .env to send real emails.",
        "",
      ].join("\n"),
    );
    return "console";
  }

  await active.sendMail({ from: fromAddress(), to, subject: message.subject, text: message.text, html: message.html });
  return "email";
}

/** Startup check: can we actually log in to the mail server? */
export async function checkMailer() {
  if (!config.smtp.host) return "not configured — verification codes are printed in this console";
  try {
    await transport().verify();
    return `SMTP ready (${config.smtp.host}:${config.smtp.port})`;
  } catch (error) {
    return `SMTP ERROR — ${error?.message || error}`;
  }
}
