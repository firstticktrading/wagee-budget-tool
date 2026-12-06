import { Resend } from "resend";

/** One email, always with a plain-text version beside the HTML. */
export type Email = { to: string; subject: string; text: string; html: string };

/** Sends email. Written as an interface so tests can stand in for Resend. */
export interface Mailer {
  send(email: Email): Promise<void>;
}

/**
 * The real mailer: Resend, from EMAIL_FROM.
 *
 * With no RESEND_API_KEY, outside production, each email is printed to the
 * server log instead, so the app works on your own machine without an email
 * provider. In production a missing key is an error.
 */
export function getMailer(): Mailer {
  const key = process.env.RESEND_API_KEY;

  if (!key) {
    return {
      async send(email) {
        if (process.env.NODE_ENV === "production") {
          throw new Error("RESEND_API_KEY is not set, so emails cannot be sent.");
        }
        console.info(`[email] To ${email.to}: ${email.subject}\n${email.text}`);
      },
    };
  }

  return {
    async send(email) {
      const from = process.env.EMAIL_FROM;
      if (!from) throw new Error("EMAIL_FROM is not set.");
      const { error } = await new Resend(key).emails.send({ from, ...email });
      if (error) throw new Error(`Resend refused "${email.subject}": ${error.message}`);
    },
  };
}

/** Sign-in needs no template of its own beyond this. */
export async function sendSignInLink(to: string, url: string, cafeName: string) {
  if (!process.env.RESEND_API_KEY && process.env.NODE_ENV !== "production") {
    console.info(`[sign-in] Link for ${to}: ${url}`);
    return;
  }
  await getMailer().send({
    to,
    subject: `Your sign-in link for ${cafeName}`,
    text: `Use this link to sign in to ${cafeName}. It works once, for 15 minutes.\n\n${url}\n\nIf you did not ask for this, you can ignore this email.`,
    html: `<p>Use this link to sign in to ${escapeHtml(cafeName)}. It works once, for 15 minutes.</p><p><a href="${escapeHtml(url)}">Sign in</a></p><p>If you did not ask for this, you can ignore this email.</p>`,
  });
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
