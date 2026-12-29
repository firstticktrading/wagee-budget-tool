import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "@/db/schema";
import { accounts, orderers, sessions, signInLinks, staffUsers } from "@/db/schema";
import {
  SESSION_TTL_MS,
  SIGN_IN_LINK_LIMIT,
  SIGN_IN_LINK_LIMIT_WINDOW_MS,
  SIGN_IN_LINK_TTL_MS,
  hashToken,
  newToken,
  normaliseEmail,
} from "@/domain/auth";

/**
 * Sign-in logic, free of Next.js so it can be tested against a real Postgres.
 * Cookies and redirects live in ./session.ts.
 */

export type AuthDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export type Person =
  | { kind: "staff"; staffUserId: string }
  | { kind: "orderer"; ordererId: string };

export type Viewer =
  | {
      kind: "staff";
      cafeId: string;
      staffUserId: string;
      name: string;
      email: string;
      role: "owner" | "manager" | "staff";
    }
  | {
      kind: "orderer";
      cafeId: string;
      ordererId: string;
      /** Every Account query for an Orderer must be scoped by this. */
      accountId: string;
      name: string;
      email: string;
      authorised: boolean;
      isAccountAdmin: boolean;
    };

/**
 * Who owns this email at this cafe. Staff win over Orderers, so a staff member
 * who is also an Orderer signs in as staff. A suspended or rejected Account's
 * people cannot sign in; a pending one can, so they can see where it stands.
 */
export async function findPersonByEmail(
  db: AuthDb,
  cafeId: string,
  rawEmail: string,
): Promise<Person | null> {
  const email = normaliseEmail(rawEmail);

  const [staff] = await db
    .select({ id: staffUsers.id })
    .from(staffUsers)
    .where(
      and(
        eq(staffUsers.cafeId, cafeId),
        sql`lower(${staffUsers.email}) = ${email}`,
        eq(staffUsers.active, true),
      ),
    )
    .limit(1);
  if (staff) return { kind: "staff", staffUserId: staff.id };

  const [orderer] = await db
    .select({ id: orderers.id, status: accounts.status })
    .from(orderers)
    .innerJoin(accounts, eq(accounts.id, orderers.accountId))
    .where(and(eq(orderers.cafeId, cafeId), sql`lower(${orderers.email}) = ${email}`))
    .limit(1);
  if (orderer && (orderer.status === "pending" || orderer.status === "approved")) {
    return { kind: "orderer", ordererId: orderer.id };
  }
  return null;
}

function personColumns(person: Person) {
  return person.kind === "staff"
    ? { staffUserId: person.staffUserId, ordererId: null }
    : { staffUserId: null, ordererId: person.ordererId };
}

function personMatches(person: Person, table: typeof signInLinks | typeof sessions) {
  return person.kind === "staff"
    ? eq(table.staffUserId, person.staffUserId)
    : eq(table.ordererId, person.ordererId);
}

/**
 * Issues a Sign-in Link and returns the raw token to put in the email, or null
 * if this person has asked for too many recently.
 */
export async function createSignInLink(
  db: AuthDb,
  cafeId: string,
  person: Person,
  now: Date = new Date(),
): Promise<string | null> {
  const since = new Date(now.getTime() - SIGN_IN_LINK_LIMIT_WINDOW_MS);
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(signInLinks)
    .where(and(personMatches(person, signInLinks), gt(signInLinks.createdAt, since)));
  if (count >= SIGN_IN_LINK_LIMIT) return null;

  const token = newToken();
  await db.insert(signInLinks).values({
    cafeId,
    ...personColumns(person),
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + SIGN_IN_LINK_TTL_MS),
    createdAt: now,
  });
  return token;
}

/**
 * Spends a Sign-in Link. The check and the spend are one UPDATE, so two
 * requests racing with the same token cannot both succeed.
 */
export async function consumeSignInLink(
  db: AuthDb,
  token: string,
  now: Date = new Date(),
): Promise<{ cafeId: string; person: Person } | null> {
  const [link] = await db
    .update(signInLinks)
    .set({ usedAt: now })
    .where(
      and(
        eq(signInLinks.tokenHash, hashToken(token)),
        isNull(signInLinks.usedAt),
        gt(signInLinks.expiresAt, now),
      ),
    )
    .returning();
  if (!link) return null;

  const person: Person = link.staffUserId
    ? { kind: "staff", staffUserId: link.staffUserId }
    : { kind: "orderer", ordererId: link.ordererId! };
  return { cafeId: link.cafeId, person };
}

/**
 * Whether this Sign-in Link, used or expired, was issued to this same person.
 * It signs nobody in: it only tells someone who already has a Session that the
 * link was theirs.
 */
export async function isOwnSignInLink(
  db: AuthDb,
  token: string,
  person: Person,
): Promise<boolean> {
  const [link] = await db
    .select({ id: signInLinks.id })
    .from(signInLinks)
    .where(and(eq(signInLinks.tokenHash, hashToken(token)), personMatches(person, signInLinks)))
    .limit(1);
  return link !== undefined;
}

/** Starts a Session and returns the raw token for the cookie. */
export async function createSession(
  db: AuthDb,
  cafeId: string,
  person: Person,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    cafeId,
    ...personColumns(person),
    tokenHash: hashToken(token),
    expiresAt,
    createdAt: now,
  });
  return { token, expiresAt };
}

export async function deleteSession(db: AuthDb, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/**
 * Who is behind this cookie, or null. Staff and Orderers are re-checked on
 * every read, so deactivating someone, or suspending an Account, takes effect
 * at once rather than when their Session runs out.
 */
export async function resolveSession(
  db: AuthDb,
  token: string,
  now: Date = new Date(),
): Promise<Viewer | null> {
  const live = and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now));

  const [staff] = await db
    .select({
      cafeId: sessions.cafeId,
      staffUserId: staffUsers.id,
      name: staffUsers.name,
      email: staffUsers.email,
      role: staffUsers.role,
    })
    .from(sessions)
    .innerJoin(staffUsers, eq(staffUsers.id, sessions.staffUserId))
    .where(and(live, eq(staffUsers.active, true)))
    .limit(1);
  if (staff) return { kind: "staff", ...staff };

  const [orderer] = await db
    .select({
      cafeId: sessions.cafeId,
      ordererId: orderers.id,
      accountId: orderers.accountId,
      name: orderers.name,
      email: orderers.email,
      authorised: orderers.authorised,
      isAccountAdmin: orderers.isAccountAdmin,
      accountStatus: accounts.status,
    })
    .from(sessions)
    .innerJoin(orderers, eq(orderers.id, sessions.ordererId))
    .innerJoin(accounts, eq(accounts.id, orderers.accountId))
    .where(live)
    .limit(1);
  if (orderer && (orderer.accountStatus === "pending" || orderer.accountStatus === "approved")) {
    const { accountStatus: _status, ...rest } = orderer;
    return { kind: "orderer", ...rest };
  }
  return null;
}
