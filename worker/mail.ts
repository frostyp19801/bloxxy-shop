/**
 * Verification emails. Workers have no nodemailer, so this speaks SMTP directly
 * over Cloudflare's TCP sockets: free, and no domain name needed. Brevo's web API
 * is supported as an alternative. With neither set up nothing is sent, and the
 * code only appears in the Worker's private logs, never in the browser.
 */
import { connect } from "cloudflare:sockets";
import { SHOP_NAME, base64, type Env } from "./util";

export type Delivery = "email" | "console";

const smtpReady = (env: Env) => Boolean(env.GMAIL_USER && env.GMAIL_APP_PASSWORD);
export const mailDelivery = (env: Env): Delivery =>
  env.GMAIL_USER && (env.BREVO_API_KEY || env.GMAIL_APP_PASSWORD) ? "email" : "console";

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** Subject, plain-text and HTML bodies for the verification email. */
function buildVerificationEmail(name: string, code: string, minutes: number) {
  const shop = SHOP_NAME;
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

const encodeBody = (text: string) => base64(new TextEncoder().encode(text)).replace(/.{76}/g, "$&\r\n");

async function sendSmtp(env: Env, to: string, message: { subject: string; text: string; html: string }): Promise<void> {
  const user = (env.GMAIL_USER ?? "").trim();
  const password = (env.GMAIL_APP_PASSWORD ?? "").replace(/\s+/g, "");
  const boundary = `bloxxy-${crypto.randomUUID()}`;
  const part = (type: string, body: string) =>
    `--${boundary}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${encodeBody(body)}\r\n`;
  const data = [
    `From: "${SHOP_NAME}" <${user}>`,
    `To: <${to}>`,
    `Subject: ${message.subject}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@${user.split("@")[1]}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `${part("text/plain", message.text)}${part("text/html", message.html)}--${boundary}--`,
  ].join("\r\n");

  const socket = connect(
    { hostname: env.SMTP_HOST || "smtp.gmail.com", port: Number(env.SMTP_PORT || 465) },
    { secureTransport: env.SMTP_SECURE === "false" ? "off" : "on", allowHalfOpen: false },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const talk = async () => {
    const reader = socket.readable.getReader();
    const writer = socket.writable.getWriter();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let buffer = "";
    /** Sends one command and waits for its complete reply. */
    const step = async (command: string | null, expected: string) => {
      if (command !== null) await writer.write(encoder.encode(`${command}\r\n`));
      // A reply ends with a line like "250 text"; "250-text" means more is coming.
      while (!/(?:^|\r\n)\d{3} [^\r\n]*\r\n$/.test(buffer)) {
        const { value, done } = await reader.read();
        if (done) throw new Error("the mail server closed the connection");
        buffer += decoder.decode(value, { stream: true });
      }
      const reply = buffer;
      buffer = "";
      if (!reply.startsWith(expected)) throw new Error(`the mail server replied: ${reply.trim().slice(0, 200)}`);
    };
    await step(null, "220");
    await step("EHLO bloxxy-shop", "250");
    await step(`AUTH PLAIN ${base64(encoder.encode(`\0${user}\0${password}`))}`, "235");
    await step(`MAIL FROM:<${user}>`, "250");
    await step(`RCPT TO:<${to}>`, "250");
    await step("DATA", "354");
    await step(`${data}\r\n.`, "250");
    await writer.write(encoder.encode("QUIT\r\n")).catch(() => undefined);
  };
  try {
    await Promise.race([
      talk(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("the mail server took too long")), 15_000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    await socket.close().catch(() => undefined);
  }
}

async function sendBrevo(env: Env, to: string, message: { subject: string; text: string; html: string }): Promise<void> {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY ?? "", "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: SHOP_NAME, email: env.GMAIL_USER },
      to: [{ email: to }],
      subject: message.subject,
      htmlContent: message.html,
      textContent: message.text,
    }),
  });
  if (!res.ok) throw new Error(`Brevo replied ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export async function sendVerificationEmail(env: Env, to: string, name: string, code: string, minutes: number): Promise<Delivery> {
  const message = buildVerificationEmail(name, code, minutes);
  if (mailDelivery(env) === "console") {
    console.log(`Email is not set up, so nothing was sent to ${to}. Verification code: ${code}`);
    return "console";
  }
  if (env.BREVO_API_KEY) await sendBrevo(env, to, message);
  else if (smtpReady(env)) await sendSmtp(env, to, message);
  return "email";
}
