import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { isManager } from "@/domain/team";
import { createSession, findPersonByEmail, resolveSession, type AuthDb } from "@/lib/auth/core";
import { addTeamMember, listTeam, updateTeamMember } from "./core";

let db: AuthDb;
let owner: { cafeId: string; staffUserId: string };
let outsider: { cafeId: string; staffUserId: string };

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  db = pg as unknown as AuthDb;
  const make = async (slug: string) => {
    const [cafe] = await db.insert(schema.cafes).values({ name: slug, slug }).returning();
    const [boss] = await db
      .insert(schema.staffUsers)
      .values({ cafeId: cafe.id, name: "Boss", email: "Boss@Cafe.test", role: "owner" })
      .returning();
    return { cafeId: cafe.id, staffUserId: boss.id };
  };
  owner = await make("a");
  outsider = await make("b");
});

const find = async (name: string) => (await listTeam(db, owner.cafeId)).find((p) => p.name === name)!;

it("treats owners and managers, but not staff, as Managers", () => {
  expect([isManager("owner"), isManager("manager"), isManager("staff")]).toEqual([true, true, false]);
});

it("adds someone who can then sign in, and refuses the same email twice", async () => {
  expect(await addTeamMember(db, owner.cafeId, { name: "Sam", email: " Sam@Cafe.test", role: "staff" })).toEqual({ ok: true });
  const sam = await find("Sam");
  expect(await findPersonByEmail(db, owner.cafeId, "sam@cafe.test")).toEqual({ kind: "staff", staffUserId: sam.id });
  expect((await addTeamMember(db, owner.cafeId, { name: "S", email: "SAM@cafe.test", role: "manager" })).ok).toBe(false);
  expect((await addTeamMember(db, owner.cafeId, { name: "B", email: "boss@cafe.test", role: "staff" })).ok).toBe(false);
});

it("applies a new level, and a switched-off login, to someone already signed in", async () => {
  const sam = await find("Sam");
  const { token } = await createSession(db, owner.cafeId, { kind: "staff", staffUserId: sam.id });
  expect((await updateTeamMember(db, owner, sam.id, { role: "manager" })).ok).toBe(true);
  expect(await resolveSession(db, token)).toMatchObject({ role: "manager" });
  expect((await updateTeamMember(db, owner, sam.id, { active: false })).ok).toBe(true);
  expect(await resolveSession(db, token)).toBeNull();
});

it("never lets anyone change the owner, themselves, or another cafe's people", async () => {
  const sam = await find("Sam");
  const asSam = { cafeId: owner.cafeId, staffUserId: sam.id };
  expect((await updateTeamMember(db, asSam, owner.staffUserId, { active: false })).ok).toBe(false);
  expect((await updateTeamMember(db, asSam, sam.id, { active: true })).ok).toBe(false);
  expect((await updateTeamMember(db, outsider, sam.id, { active: true })).ok).toBe(false);
  expect(await find("Boss")).toMatchObject({ role: "owner", active: true });
  expect(await find("Sam")).toMatchObject({ active: false });
});
