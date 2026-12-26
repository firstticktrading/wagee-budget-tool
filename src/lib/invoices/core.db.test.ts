import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { PDFDocument } from "pdf-lib";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { accountActivity, owedByAccount } from "@/lib/accounts/core";
import type { Email, Mailer } from "@/lib/email";
import { cancelOrder } from "@/lib/orders/core";
import {
  accountsToInvoice,
  createInvoice,
  emailInvoice,
  getInvoice,
  issueInvoice,
  listAccountInvoices,
  setInvoicePaid,
  withdrawInvoice,
} from "./core";
import { renderInvoicePdf } from "./pdf";

/** Invoices against a real Postgres. Opt in with TEST_DATABASE_URL pointing at a migrated database. */
const url = process.env.TEST_DATABASE_URL;
const MELB = "Australia/Melbourne";

describe.skipIf(!url)("invoices against Postgres", () => {
  const client = postgres(url ?? "", { max: 10, onnotice: () => {} });
  const db = drizzle(client, { schema: s }) as unknown as Db;
  const now = new Date("2027-01-01T02:00:00Z");
  const sent: Email[] = [];
  const mailer: Mailer = { send: async (e) => void sent.push(e) };

  let cafeId: string;
  let staffUserId: string;
  let accountId: string;
  let n = 0;

  beforeAll(async () => {
    const [cafe] = await db.insert(s.cafes).values({ name: "Bill Cafe", slug: `bill-${crypto.randomUUID()}` }).returning();
    cafeId = cafe.id;
    const [staff] = await db.insert(s.staffUsers).values({ cafeId, name: "Sam", email: "sam@cafe.test" }).returning();
    staffUserId = staff.id;
  });
  beforeEach(async () => {
    sent.length = 0;
    await db.update(s.cafes).set({ abn: "51 824 753 556", invoicePaymentDetails: "BSB 000-000" }).where(eq(s.cafes.id, cafeId));
    const [account] = await db
      .insert(s.accounts)
      .values({ cafeId, businessName: "Bolt & Co", contactEmail: "pay@bolt.test", status: "approved", invoicingEnabled: true })
      .returning();
    accountId = account.id;
  });
  afterAll(async () => {
    if (cafeId) {
      await db.delete(s.invoices).where(eq(s.invoices.cafeId, cafeId));
      await db.delete(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId));
      await db.delete(s.cafes).where(eq(s.cafes.id, cafeId));
    }
    await client.end();
  });

  async function order(serviceDate: string, over: Partial<typeof s.cateringOrders.$inferInsert> = {}) {
    n++;
    const [slot] = await db
      .insert(s.slots)
      .values({ cafeId, serviceDate, startTime: `${String(n % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`, endTime: "23:59", capacityServes: 9, maxOrders: 9, cutoffAt: now })
      .returning();
    const [row] = await db
      .insert(s.cateringOrders)
      .values({ cafeId, accountId, slotId: slot.id, reference: `BC-${n}`, status: "confirmed", paymentMethod: "invoice", totalCents: 11_000, gstCents: 1_000, placedAt: now, ...over })
      .returning();
    await db.insert(s.cateringOrderItems).values({ cafeId, orderId: row.id, nameSnapshot: "Platter", modeSnapshot: "platter", unitPriceCents: 11_000, lineTotalCents: 11_000 });
    return row.id;
  }
  const make = async (upTo = "2026-12-31") => {
    const made = await createInvoice(db, cafeId, accountId, upTo, now);
    if (!made.ok) throw new Error(made.error);
    return made.invoiceId;
  };
  const load = async (id: string) => (await getInvoice(db, cafeId, id))!;

  it("bills standing invoice orders and counter charges up to the day, and nothing else", async () => {
    const early = await order("2026-11-20");
    const last = await order("2026-12-31");
    await order("2027-01-01");
    await order("2026-12-10", { status: "cancelled" });
    await order("2026-12-10", { paymentMethod: "card", paymentStatus: "paid" });
    // 11.30pm on 31 December in Melbourne counts; half an hour later does not.
    const charge = { cafeId, accountId, amountCents: 1_100, gstCents: 100 };
    await db.insert(s.accountCharges).values([
      { ...charge, occurredAt: new Date("2026-12-31T12:30:00Z") },
      { ...charge, occurredAt: new Date("2026-12-31T13:00:00Z") },
    ]);

    expect(await accountsToInvoice(db, cafeId, "2026-12-31", MELB)).toContainEqual({
      accountId, businessName: "Bolt & Co", count: 3, cents: 23_100,
    });
    const { invoice, lines } = await load(await make());
    expect(invoice).toMatchObject({ status: "draft", totalCents: 23_100, gstCents: 2_100, subtotalCents: 21_000, periodStart: "2026-11-20" });
    expect(lines.map((l) => l.cateringOrderId)).toEqual([early, last, null]);
    expect(lines.reduce((sum, l) => sum + l.amountCents, 0)).toBe(invoice.totalCents);
  });

  it("makes one invoice when the button is pressed twice, and never bills again", async () => {
    await order("2026-12-10");
    const both = await Promise.all([
      createInvoice(db, cafeId, accountId, "2026-12-31", now),
      createInvoice(db, cafeId, accountId, "2026-12-31", now),
    ]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await createInvoice(db, cafeId, accountId, "2026-12-31", now)).ok).toBe(false);
  });

  it("won't bill for food still to come, or another cafe's Account", async () => {
    await order("2026-12-10");
    expect((await createInvoice(db, cafeId, accountId, "2027-01-02", now)).ok).toBe(false);
    expect((await createInvoice(db, crypto.randomUUID(), accountId, "2026-12-31", now)).ok).toBe(false);
  });

  it("needs the ABN and how to pay before it is issued, then keeps what it was sent with", async () => {
    await order("2026-12-10");
    const id = await make();
    await db.update(s.cafes).set({ abn: null }).where(eq(s.cafes.id, cafeId));
    expect(await emailInvoice(db, mailer, cafeId, id, now)).toMatchObject({ ok: false, error: expect.stringContaining("ABN") });
    expect(sent).toHaveLength(0);

    await db.update(s.cafes).set({ abn: "51 824 753 556" }).where(eq(s.cafes.id, cafeId));
    expect(await emailInvoice(db, mailer, cafeId, id, now)).toEqual({ ok: true, to: "pay@bolt.test" });
    await db.update(s.cafes).set({ invoicePaymentDetails: "Somewhere else" }).where(eq(s.cafes.id, cafeId));
    await emailInvoice(db, mailer, cafeId, id, now);

    const { invoice, document } = await load(id);
    expect(invoice).toMatchObject({ status: "issued", issuedAt: now, emailedAt: now });
    expect(document).toMatchObject({ issuedOn: "2027-01-01", dueOn: "2027-01-15" });
    expect(document.parties.paymentDetails).toBe("BSB 000-000");
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain("BSB 000-000");
    expect(sent[0].attachments?.[0].filename).toBe(`${invoice.reference}.pdf`);
    expect(sent[0].attachments?.[0].content.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("stays issued but not emailed when the email fails", async () => {
    await order("2026-12-10");
    const id = await make();
    const down: Mailer = { send: () => Promise.reject(new Error("Resend is down")) };
    expect((await emailInvoice(db, down, cafeId, id, now)).ok).toBe(false);
    expect((await load(id)).invoice).toMatchObject({ status: "issued", emailedAt: null });
  });

  it("marking it paid settles its orders and frees the credit limit, and can be undone", async () => {
    const orderId = await order("2026-12-10");
    await db.insert(s.accountCharges).values({ cafeId, accountId, amountCents: 1_100, gstCents: 100, occurredAt: new Date("2026-12-11T01:00:00Z") });
    const id = await make();
    expect((await setInvoicePaid(db, cafeId, id, true, now)).ok).toBe(false); // not issued yet
    await issueInvoice(db, cafeId, id, now);
    expect(await owedByAccount(db, accountId)).toBe(12_100);

    expect((await setInvoicePaid(db, cafeId, id, true, now)).ok).toBe(true);
    expect(await owedByAccount(db, accountId)).toBe(0);
    const paid = await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.id, orderId));
    expect(paid[0].paymentStatus).toBe("paid");
    expect((await withdrawInvoice(db, cafeId, id)).ok).toBe(false);

    await setInvoicePaid(db, cafeId, id, false, now);
    expect(await owedByAccount(db, accountId)).toBe(12_100);
  });

  it("keeps a billed order from being cancelled until its invoice is voided, then bills the rest again", async () => {
    const staff = { cafeId, staffUserId };
    const gone = await order("2026-12-10");
    await order("2026-12-11");
    const id = await make();
    await issueInvoice(db, cafeId, id, now);
    expect(await cancelOrder(db, staff, gone, "Never came", now)).toMatchObject({ ok: false, error: expect.stringContaining("Void") });

    expect(await withdrawInvoice(db, cafeId, id)).toEqual({ ok: true, deleted: false });
    expect((await load(id)).lines).toHaveLength(2); // kept on record
    expect((await cancelOrder(db, staff, gone, "Never came", now)).ok).toBe(true);
    const again = await load(await make());
    expect(again.invoice.totalCents).toBe(11_000);
    expect(again.invoice.reference).not.toBe((await load(id)).invoice.reference);
  });

  it("shows a business only invoices it was sent, and what is not invoiced yet", async () => {
    await order("2026-12-10");
    const actor = { cafeId, accountId, ordererId: crypto.randomUUID(), authorised: true, isAccountAdmin: true };
    expect((await accountActivity(db, actor, now)).toInvoiceCents).toBe(11_000);
    const id = await make();
    expect((await accountActivity(db, actor, now)).toInvoiceCents).toBe(0);
    expect(await listAccountInvoices(db, accountId)).toHaveLength(0);
    await issueInvoice(db, cafeId, id, now);
    expect(await listAccountInvoices(db, accountId)).toHaveLength(1);
    await withdrawInvoice(db, cafeId, id);
    expect(await listAccountInvoices(db, accountId)).toHaveLength(0);
  });

  it("lays a long invoice over several pages and survives letters the PDF font lacks", async () => {
    await order("2026-12-10");
    const { document } = await load(await make());
    document.parties.to.businessName = "北京 Café " + "x".repeat(200);
    document.lines = Array.from({ length: 60 }, () => document.lines[0]);
    const pdf = await PDFDocument.load(await renderInvoicePdf(document));
    expect(pdf.getPageCount()).toBeGreaterThan(2);
  });
});
