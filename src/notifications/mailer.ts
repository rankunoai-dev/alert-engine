import nodemailer, { type Transporter } from "nodemailer";
import { getSettings } from "@/core/config/env";
import { errorMessage } from "@/core/errors";

/**
 * Standard SMTP delivery via nodemailer. sendEmail never throws: delivery
 * problems come back as { sent: false, error } so the runner can record them
 * on the run instead of losing the run's results.
 */
export interface EmailMessage {
  to: string[];
  subject: string;
  html: string;
  text: string;
}

export interface DeliveryResult {
  sent: boolean;
  error?: string;
  messageId?: string;
}

const globalForMail = globalThis as unknown as { __alertTransport?: Transporter };

export function smtpConfigProblem(): string | null {
  const s = getSettings();
  if (!s.SMTP_HOST) return "SMTP_HOST is not set";
  if (!s.SMTP_FROM) return "SMTP_FROM is not set";
  if (s.SMTP_USER && !s.SMTP_PASS) return "SMTP_USER is set but SMTP_PASS is empty";
  return null;
}

function transport(): Transporter {
  if (!globalForMail.__alertTransport) {
    const s = getSettings();
    globalForMail.__alertTransport = nodemailer.createTransport({
      host: s.SMTP_HOST,
      port: s.SMTP_PORT,
      secure: s.SMTP_SECURE,
      auth: s.SMTP_USER ? { user: s.SMTP_USER, pass: s.SMTP_PASS } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  }
  return globalForMail.__alertTransport;
}

export async function sendEmail(message: EmailMessage): Promise<DeliveryResult> {
  const problem = smtpConfigProblem();
  if (problem) return { sent: false, error: `Email not sent: ${problem}` };
  if (message.to.length === 0) return { sent: false, error: "Email not sent: monitor has no recipients" };
  try {
    const info = await transport().sendMail({
      from: getSettings().SMTP_FROM,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    return { sent: false, error: `SMTP error: ${errorMessage(err)}` };
  }
}

/** Opens an SMTP connection and authenticates, without sending anything. */
export async function verifySmtp(): Promise<{ ok: boolean; message: string }> {
  const problem = smtpConfigProblem();
  if (problem) return { ok: false, message: problem };
  try {
    await transport().verify();
    return { ok: true, message: `Connected to ${getSettings().SMTP_HOST}` };
  } catch (err) {
    return { ok: false, message: `SMTP error: ${errorMessage(err)}` };
  }
}
