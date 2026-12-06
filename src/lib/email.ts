import { Resend } from "resend";

/**
 * The one email sign-in needs. The wider transactional email work (order
 * confirmations, quotes) is T7 and builds on its own.
 *
 * With no RESEND_API_KEY, outside production, the link is printed to the server
 * log so you can sign in on your own machine without an email provider.
 *
 * With no RESEND_API_KEY and SHOW_SIGN_IN_LINKS=true, it returns "show": the
 * caller puts the link on screen. That is for a private test deploy before
 * email is set up, and lets anyone who knows a staff email sign in as them, so
 * it must never be set on the real site.
 */
export async function sendSignInLink(
  to: string,
  url: string,
  cafeName: string,
): Promise<"sent" | "show"> {
  const key = process.env.RESEND_API_KEY;

  if (!key) {
    if (process.env.SHOW_SIGN_IN_LINKS === "true") return "show";
    if (process.env.NODE_ENV === "production") {
      throw new Error("RESEND_API_KEY is not set, so sign-in emails cannot be sent.");
    }
    console.info(`[sign-in] Link for ${to}: ${url}`);
    return "sent";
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
  return "sent";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
