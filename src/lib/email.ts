import { Resend } from "resend";

/**
 * The one email sign-in needs. The wider transactional email work (order
 * confirmations, quotes) is T7 and builds on its own.
 *
 * With no RESEND_API_KEY, outside production, the link is printed to the server
 * log so you can sign in on your own machine without an email provider.
 */
export async function sendSignInLink(to: string, url: string, cafeName: string) {
  const key = process.env.RESEND_API_KEY;

  if (!key) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("RESEND_API_KEY is not set, so sign-in emails cannot be sent.");
    }
    console.info(`[sign-in] Link for ${to}: ${url}`);
    return;
  }

  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM is not set.");

  const { error } = await new Resend(key).emails.send({
    from,
    to,
    subject: `Your sign-in link for ${cafeName}`,
    text: `Use this link to sign in to ${cafeName}. It works once, for 15 minutes.\n\n${url}\n\nIf you did not ask for this, you can ignore this email.`,
    html: `<p>Use this link to sign in to ${escapeHtml(cafeName)}. It works once, for 15 minutes.</p><p><a href="${escapeHtml(url)}">Sign in</a></p><p>If you did not ask for this, you can ignore this email.</p>`,
  });
  if (error) throw new Error(`Resend refused the sign-in email: ${error.message}`);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
