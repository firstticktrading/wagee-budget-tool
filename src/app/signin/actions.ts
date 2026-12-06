"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { appBaseUrl } from "@/lib/app-url";
import { getCurrentCafe } from "@/lib/cafe";
import { sendSignInLink } from "@/lib/email";
import { consumeSignInLink, createSignInLink, findPersonByEmail } from "@/lib/auth/core";
import { endSession, startSession } from "@/lib/auth/session";

export type RequestState = {
  sent: boolean;
  error: string | null;
  /** Only on a test deploy with SHOW_SIGN_IN_LINKS=true and no email set up. */
  previewLink?: string;
};

/**
 * Always answers the same way whether or not the email belongs to anyone, so
 * the form cannot be used to find out who has an Account.
 */
export async function requestSignIn(
  _prev: RequestState,
  formData: FormData,
): Promise<RequestState> {
  const parsed = z.string().trim().email().safeParse(formData.get("email"));
  if (!parsed.success) return { sent: false, error: "Enter your email address" };

  try {
    const db = getDb();
    const cafe = await getCurrentCafe();
    const person = await findPersonByEmail(db, cafe.id, parsed.data);
    if (person) {
      const token = await createSignInLink(db, cafe.id, person);
      if (token) {
        const url = `${await appBaseUrl()}/signin/verify?token=${encodeURIComponent(token)}`;
        const outcome = await sendSignInLink(parsed.data, url, cafe.name);
        if (outcome === "show") return { sent: true, error: null, previewLink: url };
      }
    }
  } catch (error) {
    // Not shown to the visitor, or it would reveal what exists. It must reach
    // the server log.
    console.error("Sign-in request failed", error);
  }
  return { sent: true, error: null };
}

/** Runs only when the person presses the button, never on a plain GET. */
export async function verifySignIn(formData: FormData) {
  const token = z.string().min(1).safeParse(formData.get("token"));
  const spent = token.success ? await consumeSignInLink(getDb(), token.data) : null;
  if (!spent) redirect("/signin?error=link");

  await startSession(spent.cafeId, spent.person);
  redirect(spent.person.kind === "staff" ? "/admin" : "/account");
}

export async function signOut() {
  await endSession();
  redirect("/signin");
}
