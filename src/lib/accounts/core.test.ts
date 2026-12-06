import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import {
  accountActivity,
  addOrderer,
  applyForAccount,
  assessCharge,
  listOrderers,
  moveAccount,
  setInvoicingTerms,
  updateOrderer,
  type AccountsDb,
  type Actor,
} from "./core";

const MELB = "Australia/Melbourne";
// Thursday 10 December 2026, 9:30 am in Melbourne.
const NOW = new Date("2026-12-09T22:30:00Z");

let db: AccountsDb;
let cafeId: string;
let staffId: string;
let slotId: string;

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  db = pg as unknown as AccountsDb;

  const [cafe] = await db.insert(schema.cafes).values({ name: "Cafe", slug: "c" }).returning();
  cafeId = cafe.id;
  const [staff] = await db
    .insert(schema.staffUsers)
    .values({ cafeId, name: "Sam", email: "sam@cafe.test", role: "owner" })
    .returning();
  staffId = staff.id;
  const [slot] = await db
    .insert(schema.slots)
    .values({
      cafeId,
      serviceDate: "2026-12-11",
      startTime: "12:00",
      endTime: "13:00",
      capacityServes: 100,
      maxOrders: 4,
      cutoffAt: new Date("2026-12-10T07:00:00Z"),
    })
    .returning();
  slotId = slot.id;
});

const application = (n: string) => ({
  businessName: `Business ${n}`,
  abn: null,
  contactName: `Admin ${n}`,
  contactEmail: `Admin@${n}.test`,
  contactPhone: null,
  addressLine1: null,
  suburb: null,
  postcode: null,
});

async function actorFor(ordererId: string): Promise<Actor> {
  const [o] = await db.select().from(schema.orderers).where(eq(schema.orderers.id, ordererId));
  return {
    cafeId: o.cafeId,
    ordererId: o.id,
    accountId: o.accountId,
    authorised: o.authorised,
    isAccountAdmin: o.isAccountAdmin,
  };
}

/** A fresh, approved Invoiced Account with its admin. */
async function invoicedAccount(n: string) {
  const applied = await applyForAccount(db, cafeId, application(n));
  if (!applied.ok) throw new Error(applied.error);
  await moveAccount(db, cafeId, staffId, applied.accountId, "approved", NOW);
  await setInvoicingTerms(db, cafeId, applied.accountId, {
    invoicingEnabled: true,
    paymentTermsDays: 14,
    creditLimitCents: null,
    purchaseOrderRequired: false,
  });
  return { ...applied, admin: await actorFor(applied.ordererId) };
}

let orderSeq = 0;
async function invoiceOrder(accountId: string, ordererId: string, totalCents: number, placedAt: Date) {
  await db.insert(schema.cateringOrders).values({
    cafeId,
    reference: `T-${++orderSeq}`,
    accountId,
    ordererId,
    slotId,
    totalCents,
    paymentMethod: "invoice",
    placedAt,
  });
}

describe("Applying for an Account", () => {
  it("starts pending, without invoicing, with the applicant as its admin", async () => {
    const result = await applyForAccount(db, cafeId, application("apply"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [account] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.id, result.accountId));
    expect(account.status).toBe("pending");
    expect(account.invoicingEnabled).toBe(false);

    const admin = await actorFor(result.ordererId);
    expect(admin).toMatchObject({ authorised: true, isAccountAdmin: true });
  });

  it("refuses an email that already orders here", async () => {
    await applyForAccount(db, cafeId, application("dupe"));
    const again = await applyForAccount(db, cafeId, {
      ...application("dupe"),
      contactEmail: " ADMIN@dupe.test ",
    });
    expect(again.ok).toBe(false);
  });
});

describe("Only the cafe grants invoicing", () => {
  it("will not make a pending Account an Invoiced Account", async () => {
    const applied = await applyForAccount(db, cafeId, application("early"));
    if (!applied.ok) throw new Error(applied.error);
    const result = await setInvoicingTerms(db, cafeId, applied.accountId, {
      invoicingEnabled: true,
      paymentTermsDays: 14,
      creditLimitCents: null,
      purchaseOrderRequired: false,
    });
    expect(result.ok).toBe(false);
  });

  it("refuses an invoice charge from an Account that is not approved", async () => {
    const applied = await applyForAccount(db, cafeId, application("unapproved"));
    if (!applied.ok) throw new Error(applied.error);
    expect(
      await assessCharge(db, { ordererId: applied.ordererId, amountCents: 100, timeZone: MELB, now: NOW }),
    ).toEqual({ allowed: false, reason: "account_not_approved" });
  });

  it("refuses an invoice charge from an approved Account without invoicing", async () => {
    const applied = await applyForAccount(db, cafeId, application("cardonly"));
    if (!applied.ok) throw new Error(applied.error);
    await moveAccount(db, cafeId, staffId, applied.accountId, "approved", NOW);
    expect(
      await assessCharge(db, { ordererId: applied.ordererId, amountCents: 100, timeZone: MELB, now: NOW }),
    ).toEqual({ allowed: false, reason: "not_invoiced_account" });
  });

  it("withdraws invoicing when an Account is suspended", async () => {
    const { accountId, ordererId } = await invoicedAccount("suspend");
    await moveAccount(db, cafeId, staffId, accountId, "suspended", NOW);
    await moveAccount(db, cafeId, staffId, accountId, "approved", NOW);
    expect(
      (await assessCharge(db, { ordererId, amountCents: 100, timeZone: MELB, now: NOW })).allowed,
    ).toBe(false);
  });

  it("cannot reach another cafe's Account", async () => {
    const { accountId } = await invoicedAccount("tenancy");
    const [other] = await db.insert(schema.cafes).values({ name: "Other", slug: "o" }).returning();
    expect((await moveAccount(db, other.id, staffId, accountId, "suspended", NOW)).ok).toBe(false);
  });
});

describe("Only an Account Admin authorises that Account's people", () => {
  it("lets the admin add an Authorised Orderer with a Spend Limit", async () => {
    const { admin } = await invoicedAccount("adds");
    const added = await addOrderer(db, admin, {
      name: "Pat",
      email: "pat@adds.test",
      authorised: true,
      isAccountAdmin: false,
      spendLimitCents: 2_000,
      spendLimitPeriod: "per_day",
    });
    expect(added.ok).toBe(true);
    expect((await listOrderers(db, admin)).map((o) => o.name)).toEqual(["Admin adds", "Pat"]);
  });

  it("does not let an ordinary Orderer add or change anyone", async () => {
    const { admin } = await invoicedAccount("plain");
    const added = await addOrderer(db, admin, {
      name: "Pat",
      email: "pat@plain.test",
      authorised: true,
      isAccountAdmin: false,
      spendLimitCents: null,
      spendLimitPeriod: null,
    });
    if (!added.ok) throw new Error(added.error);
    const pat = await actorFor(added.ordererId);

    expect(
      (
        await addOrderer(db, pat, {
          name: "Friend",
          email: "friend@plain.test",
          authorised: true,
          isAccountAdmin: true,
          spendLimitCents: null,
          spendLimitPeriod: null,
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await updateOrderer(db, pat, pat.ordererId, {
          name: "Pat",
          authorised: true,
          isAccountAdmin: true,
          spendLimitCents: null,
          spendLimitPeriod: null,
        })
      ).ok,
    ).toBe(false);
    expect(await listOrderers(db, pat)).toEqual([]);
  });

  it("does not let one Account's admin change another Account's people", async () => {
    const a = await invoicedAccount("mine");
    const b = await invoicedAccount("theirs");
    const result = await updateOrderer(db, a.admin, b.ordererId, {
      name: "Hijacked",
      authorised: false,
      isAccountAdmin: false,
      spendLimitCents: 1,
      spendLimitPeriod: "per_order",
    });
    expect(result.ok).toBe(false);
    const [untouched] = await db
      .select()
      .from(schema.orderers)
      .where(eq(schema.orderers.id, b.ordererId));
    expect(untouched.name).toBe("Admin theirs");
  });

  it("stops an admin locking themselves out", async () => {
    const { admin } = await invoicedAccount("lockout");
    const result = await updateOrderer(db, admin, admin.ordererId, {
      name: "Admin lockout",
      authorised: true,
      isAccountAdmin: false,
      spendLimitCents: null,
      spendLimitPeriod: null,
    });
    expect(result.ok).toBe(false);
  });

  it("refuses an invoice charge from an Orderer the Account has not authorised", async () => {
    const { admin } = await invoicedAccount("unauth");
    const added = await addOrderer(db, admin, {
      name: "New",
      email: "new@unauth.test",
      authorised: false,
      isAccountAdmin: false,
      spendLimitCents: null,
      spendLimitPeriod: null,
    });
    if (!added.ok) throw new Error(added.error);
    expect(
      await assessCharge(db, { ordererId: added.ordererId, amountCents: 100, timeZone: MELB, now: NOW }),
    ).toEqual({ allowed: false, reason: "orderer_not_authorised" });
  });
});

describe("Spend Limits", () => {
  it("counts this week's invoice orders and Account Charges, and refuses going over", async () => {
    const { admin, accountId } = await invoicedAccount("limit");
    const added = await addOrderer(db, admin, {
      name: "Lou",
      email: "lou@limit.test",
      authorised: true,
      isAccountAdmin: false,
      spendLimitCents: 10_000,
      spendLimitPeriod: "per_week",
    });
    if (!added.ok) throw new Error(added.error);
    const lou = added.ordererId;

    // Last week's spending does not count against this week.
    await invoiceOrder(accountId, lou, 9_000, new Date("2026-12-05T01:00:00Z"));
    // This week: a $40 order on invoice, and a $25 counter charge.
    await invoiceOrder(accountId, lou, 4_000, new Date("2026-12-07T01:00:00Z"));
    await db.insert(schema.accountCharges).values({
      cafeId,
      accountId,
      ordererId: lou,
      amountCents: 2_500,
      occurredAt: new Date("2026-12-08T01:00:00Z"),
    });
    // A card order is not charged to the Account.
    await db.insert(schema.cateringOrders).values({
      cafeId,
      reference: `T-${++orderSeq}`,
      accountId,
      ordererId: lou,
      slotId,
      totalCents: 50_000,
      paymentMethod: "card",
      placedAt: new Date("2026-12-08T01:00:00Z"),
    });

    expect(
      await assessCharge(db, { ordererId: lou, amountCents: 3_500, timeZone: MELB, now: NOW }),
    ).toEqual({ allowed: true, remainingCents: 0 });
    expect(
      await assessCharge(db, { ordererId: lou, amountCents: 3_501, timeZone: MELB, now: NOW }),
    ).toEqual({ allowed: false, reason: "over_spend_limit", overByCents: 1 });
  });
});

describe("The live view", () => {
  it("shows an admin the whole Account, an Orderer only their own, and never another Account", async () => {
    const a = await invoicedAccount("viewa");
    const b = await invoicedAccount("viewb");
    const added = await addOrderer(db, a.admin, {
      name: "Kim",
      email: "kim@viewa.test",
      authorised: true,
      isAccountAdmin: false,
      spendLimitCents: null,
      spendLimitPeriod: null,
    });
    if (!added.ok) throw new Error(added.error);
    const kim = await actorFor(added.ordererId);

    await invoiceOrder(a.accountId, a.ordererId, 1_000, NOW);
    await invoiceOrder(a.accountId, kim.ordererId, 2_000, NOW);
    await invoiceOrder(b.accountId, b.ordererId, 4_000, NOW);
    await db.insert(schema.accountCharges).values({
      cafeId,
      accountId: a.accountId,
      ordererId: kim.ordererId,
      amountCents: 1_500,
      occurredAt: NOW,
      receiptImageUrl: "https://example.test/r.jpg",
    });

    const since = new Date("2026-11-30T13:00:00Z");
    const adminView = await accountActivity(db, a.admin, since);
    expect(adminView.orders.map((o) => o.totalCents).sort()).toEqual([1_000, 2_000]);
    expect(adminView.charges[0].receiptImageUrl).toBe("https://example.test/r.jpg");
    expect(adminView.toInvoiceCents).toBe(4_500);

    const kimView = await accountActivity(db, kim, since);
    expect(kimView.orders.map((o) => o.totalCents)).toEqual([2_000]);
    expect(kimView.toInvoiceCents).toBe(3_500);
  });
});
