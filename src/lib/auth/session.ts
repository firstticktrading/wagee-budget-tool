import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { SESSION_COOKIE } from "@/domain/auth";
import { isManager } from "@/domain/team";
import {
  createSession,
  deleteSession,
  resolveSession,
  type Person,
  type Viewer,
} from "./core";

/**
 * The Next.js side of signing in: cookies and redirects. Every page and server
 * action that needs to know who is asking goes through here.
 */

export async function getViewer(): Promise<Viewer | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return resolveSession(getDb(), token);
}

/**
 * Anyone who works at the cafe. This is enough only for looking at Catering
 * Orders and moving them along; everything else in the admin takes a Manager,
 * so use requireManager() there. Call one of the two first in every admin page
 * AND every admin server action: a server action is a public POST endpoint, so a layout that gates the
 * page does not protect it.
 */
export async function requireStaff() {
  const viewer = await getViewer();
  if (!viewer || viewer.kind !== "staff") redirect("/signin");
  return viewer;
}

/** A Manager only. Other staff are sent back to the orders, which they can see. */
export async function requireManager() {
  const staff = await requireStaff();
  if (!isManager(staff.role)) redirect("/admin/orders");
  return staff;
}

/** An Orderer only. Scope every query by the returned `accountId`. */
export async function requireOrderer() {
  const viewer = await getViewer();
  if (!viewer || viewer.kind !== "orderer") redirect("/signin");
  return viewer;
}

/**
 * Starts a fresh Session for this person. Any Session this browser already had
 * is ended first, so a cookie that was planted before sign-in is worthless.
 */
export async function startSession(cafeId: string, person: Person) {
  const store = await cookies();
  const db = getDb();

  const old = store.get(SESSION_COOKIE)?.value;
  if (old) await deleteSession(db, old);

  const { token, expiresAt } = await createSession(db, cafeId, person);
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(getDb(), token);
  store.delete(SESSION_COOKIE);
}
