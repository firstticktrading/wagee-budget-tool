import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { SESSION_TTL_MS, SIGN_IN_LINK_LIMIT, SIGN_IN_LINK_TTL_MS } from "@/domain/auth";
import {
  consumeSignInLink,
  createSession,
  createSignInLink,
  deleteSession,
  findPersonByEmail,
  isOwnSignInLink,
  resolveSession,
  type AuthDb,
} from "./core";

let db: AuthDb;
let cafeId: string;
let otherCafeId: string;
let staffId: string;
let accountId: string;
let ordererId: string;

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  db = pg as unknown as AuthDb;

  const [cafe] = await db.insert(schema.cafes).values({ name: "Cafe A", slug: "a" }).returning();
  const [other] = await db.insert(schema.cafes).values({ name: "Cafe B", slug: "b" }).returning();
  cafeId = cafe.id;
  otherCafeId = other.id;

  const [staff] = await db
    .insert(schema.staffUsers)
    .values({ cafeId, name: "Sam", email: "Sam@Example.com", role: "owner" })
    .returning();
  staffId = staff.id;

  const [account] = await db
    .insert(schema.accounts)
    .values({ cafeId, businessName: "Acme", status: "approved" })
    .returning();
  accountId = account.id;
  const [orderer] = await db
    .insert(schema.orderers)
    .values({ cafeId, accountId, name: "Olive", email: "olive@acme.test", authorised: true })
    .returning();
  ordererId = orderer.id;
});

const T0 = new Date("2026-12-07T01:00:00Z");
const after = (ms: number) => new Date(T0.getTime() + ms);

describe("Sign-in Link", () => {
  it("works once", async () => {
    const token = (await createSignInLink(db, cafeId, { kind: "staff", staffUserId: staffId }, T0))!;
    const first = await consumeSignInLink(db, token, after(1000));
    expect(first?.person).toEqual({ kind: "staff", staffUserId: staffId });
    expect(await consumeSignInLink(db, token, after(2000))).toBeNull();
  });

  it("cannot be spent twice by two requests at the same moment", async () => {
    const token = (await createSignInLink(db, cafeId, { kind: "orderer", ordererId }, T0))!;
    const results = await Promise.all([
      consumeSignInLink(db, token, after(1000)),
      consumeSignInLink(db, token, after(1000)),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("expires", async () => {
    const token = (await createSignInLink(db, cafeId, { kind: "staff", staffUserId: staffId }, T0))!;
    expect(await consumeSignInLink(db, token, after(SIGN_IN_LINK_TTL_MS))).toBeNull();
  });

  it("is still good a moment before it expires", async () => {
    const token = (await createSignInLink(db, cafeId, { kind: "staff", staffUserId: staffId }, T0))!;
    expect(await consumeSignInLink(db, token, after(SIGN_IN_LINK_TTL_MS - 1))).not.toBeNull();
  });

  it("is refused for a token that was never issued", async () => {
    expect(await consumeSignInLink(db, "made-up", T0)).toBeNull();
  });

  it("is still recognised as its own person's after use, and as nobody else's", async () => {
    const t = new Date("2026-12-09T01:00:00Z");
    const sam = { kind: "staff", staffUserId: staffId } as const;
    const token = (await createSignInLink(db, cafeId, sam, t))!;
    await consumeSignInLink(db, token, t);
    expect(await isOwnSignInLink(db, token, sam)).toBe(true);
    expect(await isOwnSignInLink(db, token, { kind: "orderer", ordererId })).toBe(false);
    expect(await isOwnSignInLink(db, "made-up", sam)).toBe(false);
  });

  it("limits how many one person can request", async () => {
    const person = { kind: "orderer", ordererId } as const;
    const t = new Date("2026-12-08T01:00:00Z");
    const issued: (string | null)[] = [];
    for (let i = 0; i < SIGN_IN_LINK_LIMIT + 1; i++) {
      issued.push(await createSignInLink(db, cafeId, person, t));
    }
    expect(issued.slice(0, SIGN_IN_LINK_LIMIT).every(Boolean)).toBe(true);
    expect(issued[SIGN_IN_LINK_LIMIT]).toBeNull();
  });
});

describe("Session", () => {
  it("identifies staff and an Orderer, and an Orderer carries only their own Account", async () => {
    const s = await createSession(db, cafeId, { kind: "staff", staffUserId: staffId }, T0);
    expect(await resolveSession(db, s.token, after(1000))).toMatchObject({ kind: "staff", staffUserId: staffId });

    const o = await createSession(db, cafeId, { kind: "orderer", ordererId }, T0);
    expect(await resolveSession(db, o.token, after(1000))).toMatchObject({
      kind: "orderer",
      ordererId,
      accountId,
    });
  });

  it("ends when it expires or is deleted", async () => {
    const s = await createSession(db, cafeId, { kind: "staff", staffUserId: staffId }, T0);
    expect(await resolveSession(db, s.token, after(SESSION_TTL_MS))).toBeNull();
    await deleteSession(db, s.token);
    expect(await resolveSession(db, s.token, after(1000))).toBeNull();
  });

  it("is refused for a token that was never issued", async () => {
    expect(await resolveSession(db, "made-up", T0)).toBeNull();
  });

  it("stops working the moment the person is deactivated", async () => {
    const [temp] = await db
      .insert(schema.staffUsers)
      .values({ cafeId, name: "Temp", email: "temp@example.com" })
      .returning();
    const s = await createSession(db, cafeId, { kind: "staff", staffUserId: temp.id }, T0);
    expect(await resolveSession(db, s.token, after(1000))).not.toBeNull();
    await db.update(schema.staffUsers).set({ active: false }).where(eq(schema.staffUsers.id, temp.id));
    expect(await resolveSession(db, s.token, after(1000))).toBeNull();
  });

  it("stops working when the Account is suspended", async () => {
    const [acct] = await db
      .insert(schema.accounts)
      .values({ cafeId, businessName: "Soon Suspended", status: "approved" })
      .returning();
    const [ord] = await db
      .insert(schema.orderers)
      .values({ cafeId, accountId: acct.id, name: "Pat", email: "pat@susp.test" })
      .returning();
    const s = await createSession(db, cafeId, { kind: "orderer", ordererId: ord.id }, T0);
    expect(await resolveSession(db, s.token, after(1000))).not.toBeNull();
    await db.update(schema.accounts).set({ status: "suspended" }).where(eq(schema.accounts.id, acct.id));
    expect(await resolveSession(db, s.token, after(1000))).toBeNull();
    expect(await findPersonByEmail(db, cafeId, "pat@susp.test")).toBeNull();
  });
});

describe("findPersonByEmail", () => {
  it("matches regardless of case and surrounding spaces", async () => {
    expect(await findPersonByEmail(db, cafeId, "  SAM@example.COM ")).toEqual({
      kind: "staff",
      staffUserId: staffId,
    });
    expect(await findPersonByEmail(db, cafeId, "olive@acme.test")).toEqual({ kind: "orderer", ordererId });
  });

  it("does not match strangers, or people at another cafe", async () => {
    expect(await findPersonByEmail(db, cafeId, "nobody@example.com")).toBeNull();
    expect(await findPersonByEmail(db, otherCafeId, "sam@example.com")).toBeNull();
  });
});
