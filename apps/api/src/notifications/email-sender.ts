import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { appConfig } from '../config.js';

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

class ResendEmailSender implements EmailSender {
  private readonly resend: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.resend = new Resend(apiKey);
  }

  async send(message: EmailMessage) {
    const { error } = await this.resend.emails.send({ from: this.from, ...message });
    if (error) throw new Error(`Resend: ${error.message}`);
  }
}

// Only when EMAIL_DRIVER=log is set (local development without a Resend key):
// emails go to the worker's log so their links can still be opened. Never
// chosen by default, because the log would hold sign-in links.
class LogEmailSender implements EmailSender {
  private readonly logger = new Logger('Email');

  async send(message: EmailMessage) {
    this.logger.log(`To ${message.to}: ${message.subject}\n${message.text}`);
  }
}

// EMAIL_DRIVER=vercel: the web app's /internal/email route sends it over Gmail
// SMTP, because Render's free plan blocks outbound SMTP ports (docs/deploy-free.md).
// Any answer but 2xx throws, so the send job retries.
class VercelEmailSender implements EmailSender {
  constructor(
    private readonly url: string,
    private readonly secret: string,
  ) {}

  async send(message: EmailMessage) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-email-secret': this.secret },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const reason = ((await res.json().catch(() => null)) as { message?: string } | null)?.message;
      throw new Error(`The email route answered ${res.status}${reason ? `: ${reason}` : ''}`);
    }
  }
}

export function createEmailSender(): EmailSender {
  if (process.env.EMAIL_DRIVER === 'vercel') {
    const secret = process.env.EMAIL_ROUTE_SECRET?.trim();
    if (!secret) throw new Error('Set EMAIL_ROUTE_SECRET, the same value as in the web app, for EMAIL_DRIVER=vercel');
    return new VercelEmailSender(`${appConfig().webUrl}/internal/email`, secret);
  }
  if (process.env.EMAIL_DRIVER === 'log') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('EMAIL_DRIVER=log is not allowed in production');
    }
    return new LogEmailSender();
  }
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error('Set RESEND_API_KEY, or EMAIL_DRIVER=log for local development');
  }
  // Resend's test sender until the sending domain exists (open question E1).
  const from = process.env.EMAIL_FROM ?? 'Creavent <onboarding@resend.dev>';
  return new ResendEmailSender(apiKey, from);
}
