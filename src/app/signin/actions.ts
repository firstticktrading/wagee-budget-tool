"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { appBaseUrl } from "@/lib/app-url";
import { getCurrentCafe } from "@/lib/cafe";
import { sendSignInLink, testSiteCodeEnabled, testSiteCodeMatches } from "@/lib/email";
import {
  consumeSignInLink,
  createSignInLink,
  findPersonByEmail,
  isOwnSignInLink,
} from "@/lib/auth/core";
import { endSession, getViewer, startSession } from "@/lib/auth/session";

export type RequestState = {
  sent: boolean;
  error: string | null;
  /** Only on a test deploy (TEST_SITE_CODE set, no email) to someone who typed the code. */
  previewLink?: string;
};

/**
 * Always answers the same way whether or not the email belongs to anyone, so
 * the form cannot be used to find out who has an Account.
 *
 * On a test site (TEST_SITE_CODE set, no email) it says more, so the owner is
 * not left guessing: too many tries, or a wrong code. A wrong code is only
 * reported once a sign-in link was created for a real person, so every guess
 * counts towards that email's sign-in limit and the code cannot be guessed
 * quickly.
 */
export async function requestSignIn(
  _prev: RequestState,
  formData: FormData,
): Promise<RequestState> {
  const parsed = z.string().trim().email().safeParse(formData.get("email"));
  if (!parsed.success) return { sent: false, error: "Enter your email address" };
  const testSite = testSiteCodeEnabled();

  try {
    const db = getDb();
    const cafe = await getCurrentCafe();
    const person = await findPersonByEmail(db, cafe.id, parsed.data);
    if (person) {
      const token = await createSignInLink(db, cafe.id, person);
      if (!token && testSite) {
        return {
          sent: false,
          error: "Too many sign-in tries for this email. Wait 15 minutes, then try again.",
        };
      }
      if (token) {
        const url = `${await appBaseUrl()}/signin/verify?token=${encodeURIComponent(token)}`;
        const outcome = await sendSignInLink(parsed.data, url, cafe.name);
        if (outcome === "show") {
          const code = String(formData.get("testSiteCode") ?? "");
          if (testSiteCodeMatches(code)) return { sent: true, error: null, previewLink: url };
          return {
            sent: false,
            error: "That test site code doesn't match. Check it in Vercel and try again.",
          };
        }
      }
    }
  } catch (error) {
    // Not shown to the visitor, or it would reveal what exists. It must reach
    // the server log.
    console.error("Sign-in request failed", error);
    if (testSite) return { sent: false, error: "Something went wrong. The details are in the Vercel logs." };
  }
  return { sent: true, error: null };
}

function homeFor(kind: "staff" | "orderer") {
  return kind === "staff" ? "/admin" : "/account";
}

/** Runs only when the person presses the button, never on a plain GET. */
export async function verifySignIn(formData: FormData) {
  const token = z.string().min(1).safeParse(formData.get("token"));
  const spent = token.success ? await consumeSignInLink(getDb(), token.data) : null;
  if (!spent) {
    // A second press, or an old link reopened, by someone it already signed in.
    const viewer = token.success ? await getViewer() : null;
    if (viewer && token.success && (await isOwnSignInLink(getDb(), token.data, viewer))) {
      redirect(homeFor(viewer.kind));
    }
    redirect("/signin?error=link");
  }

  await startSession(spent.cafeId, spent.person);
  redirect(homeFor(spent.person.kind));
}

export async function signOut() {
  await endSession();
  redirect("/signin");
}
