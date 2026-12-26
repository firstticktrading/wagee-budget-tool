import { Resend } from "resend";

/** One email, always with a plain-text version beside the HTML. */
export type Email = {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: { filename: string; content: Buffer }[];
};

/** Sends email. Written as an interface so tests can stand in for Resend. */
export interface Mailer {
  send(email: Email): Promise<void>;
}

/**
 * The real mailer: Resend, from EMAIL_FROM.
 *
 * With no RESEND_API_KEY, outside production or on a test site (see
 * testSiteCodeEnabled), each email is printed to the server log instead, so
 * the app works without an email provider. On the real site a missing key is
 * an error.
 */
export function getMailer(): Mailer {
  const key = process.env.RESEND_API_KEY;

  if (!key) {
    return {
      async send(email) {
        if (process.env.NODE_ENV === "production" && !testSiteCodeEnabled()) {
          throw new Error("RESEND_API_KEY is not set, so emails cannot be sent.");
        }
        const files = (email.attachments ?? []).map((a) => `\n[attached: ${a.filename}]`).join("");
        console.info(`[email] To ${email.to}: ${email.subject}\n${email.text}${files}`);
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

/**
 * Sign-in needs no template of its own beyond this.
 *
 * With no RESEND_API_KEY, outside production, the link is printed to the server
 * log so you can sign in on your own machine without an email provider.
 *
 * With no RESEND_API_KEY and a TEST_SITE_CODE set, it returns "show": the
 * caller may put the link on screen, but only to someone who also typed that
 * code (see testSiteCodeMatches). That is for a private test deploy before
 * email is set up, and must never be set on the real site.
 */
export async function sendSignInLink(
  to: string,
  url: string,
  cafeName: string,
): Promise<"sent" | "show"> {
  if (!process.env.RESEND_API_KEY) {
    if (testSiteCodeEnabled()) return "show";
    if (process.env.NODE_ENV !== "production") {
      console.info(`[sign-in] Link for ${to}: ${url}`);
      return "sent";
    }
  }
  await getMailer().send({
    to,
    subject: `Your sign-in link for ${cafeName}`,
    text: `Use this link to sign in to ${cafeName}. It works once, for 15 minutes.\n\n${url}\n\nIf you did not ask for this, you can ignore this email.`,
    html: `<p>Use this link to sign in to ${escapeHtml(cafeName)}. It works once, for 15 minutes.</p><p><a href="${escapeHtml(url)}">Sign in</a></p><p>If you did not ask for this, you can ignore this email.</p>`,
  });
  return "sent";
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A test deploy that shows sign-in links on screen. See sendSignInLink. */
export function testSiteCodeEnabled(): boolean {
  return !process.env.RESEND_API_KEY && (process.env.TEST_SITE_CODE ?? "").trim().length > 0;
}

/**
 * Constant-time check of the code typed on the sign-in form. Spaces at either
 * end are ignored on both sides, since a copied code often picks some up.
 */
export function testSiteCodeMatches(typedRaw: string): boolean {
  const typed = typedRaw.trim();
  const expected = (process.env.TEST_SITE_CODE ?? "").trim();
  if (!testSiteCodeEnabled() || typed.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= typed.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
