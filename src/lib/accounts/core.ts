import { and, desc, eq, gte, inArray, ne, notExists, notInArray, sql } from "drizzle-orm";
import { accountCharges, accounts, cateringOrders, invoiceLines, invoices, orderers } from "@/db/schema";
import {
  checkSpendLimit,
  mayMoveAccount,
  mayOrderOnInvoice,
  spendPeriodStart,
  type AccountStatus,
  type ChargeRefusal,
  type SpendLimitPeriod,
} from "@/domain/accounts";
import { normaliseEmail } from "@/domain/auth";
import type { AuthDb } from "@/lib/auth/core";

/**
 * Account logic, free of Next.js so it can be tested against a real Postgres.
 *
 * Two rules from ADR 0004 and T9 hold throughout:
 *  - Only the cafe approves an Account and grants invoicing. Those functions
 *    take a cafeId and are only ever called behind requireStaff().
 *  - Only an Account Admin authorises that Account's people. Those functions
 *    take the signed-in Orderer and scope every read and write by their own
 *    accountId, never by an id from the form.
 */

export type AccountsDb = AuthDb;

/** The signed-in Orderer, as requireOrderer() returns them. */
export type Actor = {
  cafeId: string;
  ordererId: string;
  accountId: string;
  authorised: boolean;
  isAccountAdmin: boolean;
};

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const EMAIL_IN_USE =
  "That email can't be added. It may already be set up with another Account here.";

async function emailInUse(db: AccountsDb, cafeId: string, email: string) {
  const [row] = await db
    .select({ id: orderers.id })
    .from(orderers)
    .where(and(eq(orderers.cafeId, cafeId), sql`lower(${orderers.email}) = ${email}`))
    .limit(1);
  return Boolean(row);
}

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

export type Application = {
  businessName: string;
  abn: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  addressLine1: string | null;
  suburb: string | null;
  postcode: string | null;
};

/**
 * A business applies. The Account starts pending, and the person applying
 * becomes its first Orderer and Account Admin, so they can sign in to see where
 * it stands and add their staff once it is approved. Nothing here grants
 * invoicing.
 */
export async function applyForAccount(
  db: AccountsDb,
  cafeId: string,
  input: Application,
): Promise<Result<{ accountId: string; ordererId: string }>> {
  const email = normaliseEmail(input.contactEmail);
  if (await emailInUse(db, cafeId, email)) return { ok: false, error: EMAIL_IN_USE };

  return db.transaction(async (tx) => {
    const [account] = await tx
      .insert(accounts)
      .values({
        cafeId,
        businessName: input.businessName,
        abn: input.abn,
        contactName: input.contactName,
        contactEmail: email,
        contactPhone: input.contactPhone,
        addressLine1: input.addressLine1,
        suburb: input.suburb,
        postcode: input.postcode,
        status: "pending",
        invoicingEnabled: false,
      })
      .returning({ id: accounts.id });

    const [orderer] = await tx
      .insert(orderers)
      .values({
        cafeId,
        accountId: account.id,
        name: input.contactName,
        email,
        phone: input.contactPhone,
        authorised: true,
        isAccountAdmin: true,
      })
      .returning({ id: orderers.id });

    return { ok: true as const, accountId: account.id, ordererId: orderer.id };
  });
}

// ---------------------------------------------------------------------------
// The cafe's side: approval and invoicing
// ---------------------------------------------------------------------------

export async function moveAccount(
  db: AccountsDb,
  cafeId: string,
  staffUserId: string,
  accountId: string,
  to: AccountStatus,
  now: Date = new Date(),
): Promise<Result> {
  const [account] = await db
    .select({ status: accounts.status })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.cafeId, cafeId)))
    .limit(1);
  if (!account) return { ok: false, error: "No such Account" };
  if (!mayMoveAccount(account.status, to)) {
    return { ok: false, error: `An Account that is ${account.status} cannot become ${to}` };
  }

  await db
    .update(accounts)
    .set(
      to === "approved"
        ? { status: to, approvedAt: now, approvedByStaffId: staffUserId }
        : // Invoicing is withdrawn with the approval, so reinstating an Account
          // is a deliberate second step rather than a side effect.
          { status: to, invoicingEnabled: false },
    )
    .where(and(eq(accounts.id, accountId), eq(accounts.cafeId, cafeId)));
  return { ok: true };
}

export type InvoicingTerms = {
  invoicingEnabled: boolean;
  paymentTermsDays: number;
  creditLimitCents: number | null;
  purchaseOrderRequired: boolean;
};

/** Makes an approved Account an Invoiced Account, or changes its terms. */
export async function setInvoicingTerms(
  db: AccountsDb,
  cafeId: string,
  accountId: string,
  terms: InvoicingTerms,
): Promise<Result> {
  const [account] = await db
    .select({ status: accounts.status })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.cafeId, cafeId)))
    .limit(1);
  if (!account) return { ok: false, error: "No such Account" };
  if (terms.invoicingEnabled && account.status !== "approved") {
    return { ok: false, error: "Approve the Account before letting it pay on invoice" };
  }

  await db
    .update(accounts)
    .set(terms)
    .where(and(eq(accounts.id, accountId), eq(accounts.cafeId, cafeId)));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// The Account's side: authorising its own people
// ---------------------------------------------------------------------------

export type OrdererInput = {
  name: string;
  email: string;
  authorised: boolean;
  isAccountAdmin: boolean;
  spendLimitCents: number | null;
  spendLimitPeriod: SpendLimitPeriod | null;
};

function requireAdmin(actor: Actor): Result {
  if (!actor.isAccountAdmin || !actor.authorised) {
    return { ok: false, error: "Only your Account's admin can change who may order" };
  }
  return { ok: true };
}

/** A limit needs both an amount and a period, or neither. */
function limitColumns(input: Pick<OrdererInput, "spendLimitCents" | "spendLimitPeriod">) {
  return input.spendLimitCents === null
    ? { spendLimitCents: null, spendLimitPeriod: null }
    : {
        spendLimitCents: input.spendLimitCents,
        spendLimitPeriod: input.spendLimitPeriod ?? ("per_order" as const),
      };
}

export async function addOrderer(
  db: AccountsDb,
  actor: Actor,
  input: OrdererInput,
): Promise<Result<{ ordererId: string }>> {
  const allowed = requireAdmin(actor);
  if (!allowed.ok) return allowed;

  const email = normaliseEmail(input.email);
  if (await emailInUse(db, actor.cafeId, email)) return { ok: false, error: EMAIL_IN_USE };

  const [row] = await db
    .insert(orderers)
    .values({
      cafeId: actor.cafeId,
      accountId: actor.accountId,
      name: input.name,
      email,
      authorised: input.authorised,
      isAccountAdmin: input.isAccountAdmin,
      ...limitColumns(input),
    })
    .returning({ id: orderers.id });
  return { ok: true, ordererId: row.id };
}

/**
 * Changes one of the Account's people. The email is not editable: it is how
 * they sign in, so a new address is a new Orderer. People are never deleted,
 * because past orders and charges name them; withdrawing authorisation is how
 * someone is removed.
 */
export async function updateOrderer(
  db: AccountsDb,
  actor: Actor,
  ordererId: string,
  input: Omit<OrdererInput, "email">,
): Promise<Result> {
  const allowed = requireAdmin(actor);
  if (!allowed.ok) return allowed;

  if (ordererId === actor.ordererId && (!input.authorised || !input.isAccountAdmin)) {
    return {
      ok: false,
      error: "You can't remove your own admin access. Ask another admin to do it.",
    };
  }

  const updated = await db
    .update(orderers)
    .set({
      name: input.name,
      authorised: input.authorised,
      isAccountAdmin: input.isAccountAdmin,
      ...limitColumns(input),
    })
    .where(and(eq(orderers.id, ordererId), eq(orderers.accountId, actor.accountId)))
    .returning({ id: orderers.id });
  if (updated.length === 0) return { ok: false, error: "No such person on your Account" };
  return { ok: true };
}

/** The Account's people. Only its admins see this list. */
export async function listOrderers(db: AccountsDb, actor: Actor) {
  if (!actor.isAccountAdmin) return [];
  return db
    .select()
    .from(orderers)
    .where(eq(orderers.accountId, actor.accountId))
    .orderBy(desc(orderers.isAccountAdmin), orderers.name);
}

// ---------------------------------------------------------------------------
// Spend Limits: checked before anything is charged to the Account
// ---------------------------------------------------------------------------

/** Statuses that do not count against a Spend Limit. */
const NOT_SPENT = ["draft", "cancelled"] as const;

/**
 * What an Orderer has charged to their Account since `since`: Catering Orders
 * on invoice plus Account Charges. Orders paid by card are not charges.
 */
export async function chargedSince(
  db: Pick<AccountsDb, "select">,
  ordererId: string,
  since: Date,
): Promise<number> {
  const [orders] = await db
    .select({ cents: sql<number>`coalesce(sum(${cateringOrders.totalCents}), 0)::int` })
    .from(cateringOrders)
    .where(
      and(
        eq(cateringOrders.ordererId, ordererId),
        eq(cateringOrders.paymentMethod, "invoice"),
        notInArray(cateringOrders.status, [...NOT_SPENT]),
        gte(cateringOrders.placedAt, since),
      ),
    );
  const [charges] = await db
    .select({ cents: sql<number>`coalesce(sum(${accountCharges.amountCents}), 0)::int` })
    .from(accountCharges)
    .where(and(eq(accountCharges.ordererId, ordererId), gte(accountCharges.occurredAt, since)));
  return orders.cents + charges.cents;
}

/**
 * What an Account owes the cafe: every Catering Order on invoice and every
 * Account Charge, billed yet or not, until the Invoice it is on is paid. Measured against the credit limit the cafe set.
 */
export async function owedByAccount(
  db: Pick<AccountsDb, "select">,
  accountId: string,
): Promise<number> {
  const [orders] = await db
    .select({ cents: sql<number>`coalesce(sum(${cateringOrders.totalCents}), 0)::int` })
    .from(cateringOrders)
    .where(
      and(
        eq(cateringOrders.accountId, accountId),
        eq(cateringOrders.paymentMethod, "invoice"),
        ne(cateringOrders.paymentStatus, "paid"),
        notInArray(cateringOrders.status, [...NOT_SPENT]),
      ),
    );
  const [charges] = await db
    .select({ cents: sql<number>`coalesce(sum(${accountCharges.amountCents}), 0)::int` })
    .from(accountCharges)
    .where(
      and(
        eq(accountCharges.accountId, accountId),
        notExists(
          db
            .select({ id: invoiceLines.id })
            .from(invoiceLines)
            .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
            .where(and(eq(invoiceLines.accountChargeId, accountCharges.id), eq(invoices.status, "paid"))),
        ),
      ),
    );
  return orders.cents + charges.cents;
}

export type ChargeAssessment =
  | { allowed: true; remainingCents: number | null }
  | { allowed: false; reason: ChargeRefusal; overByCents?: number };

/**
 * May this Orderer charge `amountCents` to their Account right now?
 *
 * Checkout (T5/T6) must refuse an invoice order unless this allows it.
 * Captured Account Charges (T10) treat `over_spend_limit` as a warning that
 * staff may override with a note, as ADR 0004 says; every other refusal holds.
 */
export async function assessCharge(
  db: Pick<AccountsDb, "select">,
  input: { ordererId: string; amountCents: number; timeZone: string; now?: Date },
): Promise<ChargeAssessment> {
  const now = input.now ?? new Date();
  const [row] = await db
    .select({
      accountStatus: accounts.status,
      invoicingEnabled: accounts.invoicingEnabled,
      accountId: accounts.id,
      creditLimitCents: accounts.creditLimitCents,
      authorised: orderers.authorised,
      spendLimitCents: orderers.spendLimitCents,
      spendLimitPeriod: orderers.spendLimitPeriod,
    })
    .from(orderers)
    .innerJoin(accounts, eq(accounts.id, orderers.accountId))
    .where(eq(orderers.id, input.ordererId))
    .limit(1);
  if (!row) return { allowed: false, reason: "orderer_not_authorised" };

  if (row.accountStatus !== "approved") return { allowed: false, reason: "account_not_approved" };
  if (!row.invoicingEnabled) return { allowed: false, reason: "not_invoiced_account" };
  if (
    !mayOrderOnInvoice({
      accountStatus: row.accountStatus,
      invoicingEnabled: row.invoicingEnabled,
      ordererAuthorised: row.authorised,
    })
  ) {
    return { allowed: false, reason: "orderer_not_authorised" };
  }

  const start = row.spendLimitPeriod
    ? spendPeriodStart(row.spendLimitPeriod, now, input.timeZone)
    : null;
  const spentCents = start ? await chargedSince(db, input.ordererId, start) : 0;
  const check = checkSpendLimit({
    limitCents: row.spendLimitCents,
    period: row.spendLimitPeriod,
    spentCents,
    amountCents: input.amountCents,
  });
  if (!check.within) {
    return { allowed: false, reason: "over_spend_limit", overByCents: check.overByCents };
  }

  if (row.creditLimitCents !== null) {
    const over = (await owedByAccount(db, row.accountId)) + input.amountCents - row.creditLimitCents;
    if (over > 0) return { allowed: false, reason: "over_credit_limit", overByCents: over };
  }
  return { allowed: true, remainingCents: check.remainingCents };
}

// ---------------------------------------------------------------------------
// The live view: what the Account has spent, as it happens
// ---------------------------------------------------------------------------

/**
 * The Account's orders and charges since `since`. An Account Admin sees
 * everyone's; any other Orderer sees only their own. Always scoped by the
 * actor's own accountId.
 */
export async function accountActivity(db: AccountsDb, actor: Actor, since: Date) {
  const own = !actor.isAccountAdmin;

  const orders = await db
    .select({
      id: cateringOrders.id,
      reference: cateringOrders.reference,
      placedAt: cateringOrders.placedAt,
      status: cateringOrders.status,
      totalCents: cateringOrders.totalCents,
      gstCents: cateringOrders.gstCents,
      paymentMethod: cateringOrders.paymentMethod,
      paymentStatus: cateringOrders.paymentStatus,
      ordererName: orderers.name,
    })
    .from(cateringOrders)
    .leftJoin(orderers, eq(orderers.id, cateringOrders.ordererId))
    .where(
      and(
        eq(cateringOrders.accountId, actor.accountId),
        gte(cateringOrders.placedAt, since),
        own ? eq(cateringOrders.ordererId, actor.ordererId) : undefined,
      ),
    )
    .orderBy(desc(cateringOrders.placedAt));

  const charges = await db
    .select({
      id: accountCharges.id,
      occurredAt: accountCharges.occurredAt,
      amountCents: accountCharges.amountCents,
      gstCents: accountCharges.gstCents,
      receiptImageUrl: accountCharges.receiptImageUrl,
      receiptReference: accountCharges.receiptReference,
      overLimitOverride: accountCharges.overLimitOverride,
      ordererName: orderers.name,
    })
    .from(accountCharges)
    .leftJoin(orderers, eq(orderers.id, accountCharges.ordererId))
    .where(
      and(
        eq(accountCharges.accountId, actor.accountId),
        gte(accountCharges.occurredAt, since),
        own ? eq(accountCharges.ordererId, actor.ordererId) : undefined,
      ),
    )
    .orderBy(desc(accountCharges.occurredAt));

  // What the next Invoice will ask for: everything not on one yet, however
  // long ago it was ordered.
  const [waitingOrders] = await db
    .select({ cents: sql<number>`coalesce(sum(${cateringOrders.totalCents}), 0)::int` })
    .from(cateringOrders)
    .where(
      and(
        eq(cateringOrders.accountId, actor.accountId),
        eq(cateringOrders.paymentMethod, "invoice"),
        notInArray(cateringOrders.status, [...NOT_SPENT]),
        notExists(
          db
            .select({ id: invoiceLines.id })
            .from(invoiceLines)
            .where(eq(invoiceLines.cateringOrderId, cateringOrders.id)),
        ),
        own ? eq(cateringOrders.ordererId, actor.ordererId) : undefined,
      ),
    );
  const [waitingCharges] = await db
    .select({ cents: sql<number>`coalesce(sum(${accountCharges.amountCents}), 0)::int` })
    .from(accountCharges)
    .where(
      and(
        eq(accountCharges.accountId, actor.accountId),
        notExists(
          db
            .select({ id: invoiceLines.id })
            .from(invoiceLines)
            .where(eq(invoiceLines.accountChargeId, accountCharges.id)),
        ),
        own ? eq(accountCharges.ordererId, actor.ordererId) : undefined,
      ),
    );
  const toInvoiceCents = waitingOrders.cents + waitingCharges.cents;

  return { orders, charges, toInvoiceCents };
}

/** For the admin list: how many people each Account has. */
export async function ordererCounts(db: AccountsDb, accountIds: string[]) {
  if (accountIds.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ accountId: orderers.accountId, count: sql<number>`count(*)::int` })
    .from(orderers)
    .where(inArray(orderers.accountId, accountIds))
    .groupBy(orderers.accountId);
  return new Map(rows.map((r) => [r.accountId, r.count]));
}
