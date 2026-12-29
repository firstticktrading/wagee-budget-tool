import { and, asc, eq, ne, sql } from "drizzle-orm";
import { staffUsers } from "@/db/schema";
import { normaliseEmail } from "@/domain/auth";
import type { AssignableRole } from "@/domain/team";
import type { AuthDb } from "@/lib/auth/core";

/**
 * The cafe's own logins, free of Next.js so it can be tested against a real
 * Postgres. Only ever called behind requireManager(), and scoped by that
 * Manager's cafe, never by anything in the form.
 */

export type TeamResult = { ok: true } | { ok: false; error: string };

export async function listTeam(db: AuthDb, cafeId: string) {
  return db
    .select({
      id: staffUsers.id,
      name: staffUsers.name,
      email: staffUsers.email,
      role: staffUsers.role,
      active: staffUsers.active,
    })
    .from(staffUsers)
    .where(eq(staffUsers.cafeId, cafeId))
    .orderBy(asc(staffUsers.role), asc(staffUsers.name));
}

export async function addTeamMember(
  db: AuthDb,
  cafeId: string,
  person: { name: string; email: string; role: AssignableRole },
): Promise<TeamResult> {
  const email = normaliseEmail(person.email);
  const taken = { ok: false, error: "That email already has a login here. Change it in the list." } as const;

  // Sign-in ignores case, and an email stored before this page may have capitals.
  const [existing] = await db
    .select({ id: staffUsers.id })
    .from(staffUsers)
    .where(and(eq(staffUsers.cafeId, cafeId), sql`lower(${staffUsers.email}) = ${email}`))
    .limit(1);
  if (existing) return taken;

  const added = await db
    .insert(staffUsers)
    .values({ cafeId, name: person.name, email, role: person.role })
    .onConflictDoNothing()
    .returning({ id: staffUsers.id });
  return added.length ? { ok: true } : taken;
}

/**
 * Changes someone's level, or switches their login off or on. Sessions are
 * checked against this row on every request, so it takes effect at once.
 * Logins are switched off rather than deleted, so order history keeps names.
 */
export async function updateTeamMember(
  db: AuthDb,
  actor: { cafeId: string; staffUserId: string },
  staffUserId: string,
  change: { role: AssignableRole } | { active: boolean },
): Promise<TeamResult> {
  if (staffUserId === actor.staffUserId) return { ok: false, error: "You can't change your own access." };
  const changed = await db
    .update(staffUsers)
    .set(change)
    .where(
      and(eq(staffUsers.id, staffUserId), eq(staffUsers.cafeId, actor.cafeId), ne(staffUsers.role, "owner")),
    )
    .returning({ id: staffUsers.id });
  return changed.length ? { ok: true } : { ok: false, error: "That person's access can't be changed." };
}
