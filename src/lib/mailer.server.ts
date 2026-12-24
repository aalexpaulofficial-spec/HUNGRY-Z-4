// Sends HUNGRY Z emails through Resend SMTP and logs every attempt to public.email_logs.
// SMTP credentials live only in server-side environment variables.
// Email failures never undo a confirmed order, payment or refund — they are logged for the admin.
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { SUPPORT_EMAIL, withEmailTextFooter, type EmailContent, type EmailKind } from "@/lib/email-templates";

export type SendResult = { sent: boolean; reason?: string };

const DEFAULT_FROM = "HUNGRY Z <no-reply@hungryz.in>";
/** Replies to any automated email reach the official inbox. The sender stays on the verified hungryz.in domain. */
const REPLY_TO = SUPPORT_EMAIL;

type SmtpConfig = { host: string; port: number; secure: boolean; user: string; pass: string; from: string; fromName: string; fromEmail: string };

function smtpConfig(): { config?: SmtpConfig; error?: string } {
  // Production originally stored these three Resend values under suffixed
  // names. Accept both forms so those deployed settings are honored without
  // copying or exposing the SMTP credential.
  const host = (process.env["SMTP_HOST"] ?? process.env["SMTP_HOSTRESEND"] ?? "").trim().toLowerCase();
  const port = Number(process.env["SMTP_PORT"] ?? "");
  const secureValue = (process.env["SMTP_SECURE"] ?? "").trim().toLowerCase();
  const user = (process.env["SMTP_USER"] ?? "").trim();
  const pass = (process.env["SMTP_PASS"] ?? process.env["SMTP_PASSRESEND"] ?? "").trim();
  const from = (process.env["SMTP_FROM"] ?? process.env["SMTP_FROMRESEND"] ?? DEFAULT_FROM).trim();
  const match = from.match(/^\s*(?:(.*?)\s*<([^<>\s]+@[^<>\s]+)>|([^<>\s]+@[^<>\s]+))\s*$/);
  const fromEmail = (match?.[2] ?? match?.[3] ?? "").toLowerCase();
  const fromName = match?.[1]?.replace(/^"|"$/g, "").trim() || "HUNGRY Z";

  if (!host || !Number.isInteger(port) || !user || !pass || !fromEmail) return { error: "Resend SMTP settings are incomplete" };
  if (host !== "smtp.resend.com") return { error: "Email sending is restricted to Resend SMTP" };
  if (user !== "resend") return { error: "Resend SMTP username is invalid" };
  const implicitTls = port === 465 && secureValue === "true";
  const startTls = port === 587 && secureValue === "false";
  if (!implicitTls && !startTls) return { error: "Use port 465 with implicit TLS or port 587 with STARTTLS" };
  if (fromEmail !== "no-reply@hungryz.in") return { error: "Sender must be no-reply@hungryz.in" };

  return { config: { host, port, secure: implicitTls, user, pass, from, fromName, fromEmail } };
}

async function deliver(to: string, msg: EmailContent, config: SmtpConfig, onceKey?: string) {
  // Resend drops a repeat of the same key for 24 hours, for when an email went out but the answer never reached us.
  const headers: Record<string, string> = onceKey ? { "Resend-Idempotency-Key": onceKey } : {};
  const isWorker = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
  if (isWorker) {
    const { WorkerMailer } = await import("worker-mailer");
    await WorkerMailer.send(
      { host: config.host, port: config.port, secure: config.secure, startTls: config.port === 587, credentials: { username: config.user, password: config.pass }, authType: "plain" },
      { from: { name: config.fromName, email: config.fromEmail }, to: { email: to }, reply: { name: config.fromName, email: REPLY_TO }, subject: msg.subject, text: msg.text, html: msg.html, headers },
    );
  } else {
    const nodemailer = await import("nodemailer");
    const t = nodemailer.default.createTransport({ host: config.host, port: config.port, secure: config.secure, requireTLS: config.port === 587, auth: { user: config.user, pass: config.pass },
      // A silent mail server must not hold up the person waiting for the page.
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000 });
    await t.sendMail({ from: config.from, to, replyTo: REPLY_TO, subject: msg.subject, text: msg.text, html: msg.html, headers });
  }
}

async function log(row: { kind: string; recipient: string; subject: string; status: "sent" | "failed" | "skipped"; error?: string | undefined; attempts: number; ref_id?: string | undefined }) {
  try {
    await supabaseAdmin.from("email_logs").insert({ ...row, error: row.error?.slice(0, 500) ?? null, ref_id: row.ref_id ?? null });
  } catch (e) {
    console.error("[mailer] could not write email log", e instanceof Error ? e.message : e);
  }
}

export async function sendEmail(kind: EmailKind, to: string, msg: EmailContent, refId?: string, onceKey?: string): Promise<SendResult> {
  const email = withEmailTextFooter(msg);
  const recipient = to.trim().toLowerCase();
  const { config, error } = smtpConfig();
  if (!config) {
    console.warn(`[mailer] ${error}; skipped ${kind} email`);
    await log({ kind, recipient, subject: msg.subject, status: "skipped", error, attempts: 0, ref_id: refId });
    return { sent: false, reason: "email_not_configured" };
  }
  let lastError = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await deliver(recipient, email, config, onceKey);
      await log({ kind, recipient, subject: email.subject, status: "sent", attempts: attempt, ref_id: refId });
      return { sent: true };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      console.error(`[mailer] ${kind} attempt ${attempt} failed: ${lastError}`);
      if (attempt === 1) await new Promise((r) => setTimeout(r, 1200));
    }
  }
  await log({ kind, recipient, subject: msg.subject, status: "failed", error: lastError, attempts: 2, ref_id: refId });
  return { sent: false, reason: "send_failed" };
}

/** Sequential retries of the same business event do not send duplicate messages. */
export async function sendEmailOnce(kind: EmailKind, to: string, msg: EmailContent, refId: string): Promise<SendResult> {
  const recipient = to.trim().toLowerCase();
  const { data, error } = await supabaseAdmin.from("email_logs")
    .select("id")
    .eq("kind", kind)
    .eq("recipient", recipient)
    .eq("ref_id", refId)
    .eq("status", "sent")
    .limit(1)
    .maybeSingle();
  if (!error && data) return { sent: true, reason: "already_sent" };
  const onceKey = createHash("sha256").update([kind, recipient, refId, msg.subject, msg.text].join("\n")).digest("hex");
  return sendEmail(kind, recipient, msg, refId, onceKey);
}
