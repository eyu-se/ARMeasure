import nodemailer from 'nodemailer';
import { HttpError } from './http.ts';

export const mailReady = () => !!(process.env.SMTP_URL && process.env.MAIL_FROM && process.env.APP_URL);

/** The public address for links in emails. It comes from the settings, never from the request, which can be faked. */
export function appUrl(): string {
  if (!mailReady()) throw new HttpError(503, 'Password reset by email is not set up on this server. Contact the person who runs it.');
  return process.env.APP_URL!.replace(/\/+$/, '');
}

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const mailer = nodemailer.createTransport(process.env.SMTP_URL!, { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 } as object);
  try { await mailer.sendMail({ from: process.env.MAIL_FROM, to, subject, text }); } finally { mailer.close(); }
}
