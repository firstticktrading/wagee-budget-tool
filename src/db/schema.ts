import { ACCOUNT_STATUSES, SPEND_LIMIT_PERIODS } from "../domain/accounts";
import { INVOICE_STATUSES, type InvoiceParties } from "../domain/invoices";
import { CATERING_ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from "../domain/orders";
import { FULFILMENT_METHODS, PRICING_MODES } from "../domain/pricing";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Schema for the cafe's corporate accounts and catering system.
 *
 * Every term here is defined in GLOSSARY.md. Keep the two in step: if a concept
 * changes shape, change the glossary in the same commit.
 *
 * Conventions
 *  - Money is always integer cents. Never floating point.
 *  - Prices are GST-inclusive, as is normal in Australia. `gstCents` records the
 *    GST component contained in a total, not an amount added on top.
 *  - Every table carries `cafeId`. One cafe is live today, but nothing about a
 *    cafe is hardcoded, so adding a second is a migration and not a rewrite.
 *    See docs/adr/0001-one-cafe-now-multi-cafe-plumbing.md.
 *  - Order and quote lines snapshot the name and price they were sold at.
 *    Menu prices change; history must not.
 */

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const accountStatus = pgEnum("account_status", ACCOUNT_STATUSES);

export const spendLimitPeriod = pgEnum("spend_limit_period", SPEND_LIMIT_PERIODS);

export const staffRole = pgEnum("staff_role", ["owner", "manager", "staff"]);

export const pricingMode = pgEnum("pricing_mode", PRICING_MODES);

export const cateringOrderStatus = pgEnum("catering_order_status", CATERING_ORDER_STATUSES);

export const fulfilmentMethod = pgEnum("fulfilment_method", FULFILMENT_METHODS);

export const paymentMethod = pgEnum("payment_method", PAYMENT_METHODS);

export const paymentStatus = pgEnum("payment_status", PAYMENT_STATUSES);

export const enquiryStatus = pgEnum("enquiry_status", [
  "new",
  "quoted",
  "won",
  "lost",
  "expired",
]);

export const enquirySource = pgEnum("enquiry_source", [
  "web",
  "phone",
  "instagram",
  "walk_in",
  "email",
]);

export const quoteStatus = pgEnum("quote_status", [
  "draft",
  "sent",
  "accepted",
  "declined",
  "expired",
  "superseded",
]);

export const discountType = pgEnum("discount_type", ["percent", "fixed"]);

export const invoiceStatus = pgEnum("invoice_status", INVOICE_STATUSES);

// ---------------------------------------------------------------------------
// Cafe — the tenancy root
// ---------------------------------------------------------------------------

export const cafes = pgTable(
  "cafes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    abn: text("abn"),
    timezone: text("timezone").notNull().default("Australia/Melbourne"),

    email: text("email"),
    phone: text("phone"),
    addressLine1: text("address_line1"),
    suburb: text("suburb"),
    state: text("state").default("VIC"),
    postcode: text("postcode"),

    // Operational rules. Deliberately columns rather than code.
    deliveryEnabled: boolean("delivery_enabled").notNull().default(true),
    deliveryFreeOverCents: integer("delivery_free_over_cents")
      .notNull()
      .default(20000),
    deliveryFeeCents: integer("delivery_fee_cents").notNull().default(1500),
    deliverySuburbs: jsonb("delivery_suburbs").$type<string[]>().notNull().default([]),
    depositPercent: integer("deposit_percent").notNull().default(0),
    quoteValidDays: integer("quote_valid_days").notNull().default(14),
    gstBasisPoints: integer("gst_basis_points").notNull().default(1000),
    /** How a business pays an Invoice, printed on it: usually a bank account. */
    invoicePaymentDetails: text("invoice_payment_details"),

    branding: jsonb("branding").$type<Record<string, string>>().notNull().default({}),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("cafes_slug_unique").on(t.slug)],
);

/** Cafe staff who run the admin and capture Account Charges. */
export const staffUsers = pgTable(
  "staff_users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    role: staffRole("role").notNull().default("staff"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("staff_users_email_unique").on(t.cafeId, t.email)],
);

// ---------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------

/**
 * Sign-in Link: the single-use, short-lived link emailed to someone who wants
 * to sign in. Only a hash of the token is stored, so a database leak cannot be
 * replayed. Belongs to exactly one person: a staff user or an Orderer.
 */
export const signInLinks = pgTable(
  "sign_in_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    staffUserId: uuid("staff_user_id").references(() => staffUsers.id, { onDelete: "cascade" }),
    ordererId: uuid("orderer_id").references(() => orderers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sign_in_links_token_unique").on(t.tokenHash),
    check(
      "sign_in_links_one_person",
      sql`(${t.staffUserId} is not null) <> (${t.ordererId} is not null)`,
    ),
  ],
);

/**
 * Session: a signed-in browser. The cookie holds a random token; only its hash
 * is stored. A session lives in the database, so it survives a restart and can
 * be revoked by deleting the row.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    staffUserId: uuid("staff_user_id").references(() => staffUsers.id, { onDelete: "cascade" }),
    ordererId: uuid("orderer_id").references(() => orderers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sessions_token_unique").on(t.tokenHash),
    check("sessions_one_person", sql`(${t.staffUserId} is not null) <> (${t.ordererId} is not null)`),
  ],
);

// ---------------------------------------------------------------------------
// Accounts and the people who order on them
// ---------------------------------------------------------------------------

/** Account: a business that orders and is billed. */
export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),

    businessName: text("business_name").notNull(),
    abn: text("abn"),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),

    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    suburb: text("suburb"),
    state: text("state"),
    postcode: text("postcode"),
    deliveryInstructions: text("delivery_instructions"),

    status: accountStatus("status").notNull().default("pending"),

    // Invoiced Account: billed on terms rather than paying at checkout.
    // Only the cafe grants this.
    invoicingEnabled: boolean("invoicing_enabled").notNull().default(false),
    paymentTermsDays: integer("payment_terms_days").notNull().default(14),
    creditLimitCents: integer("credit_limit_cents"),
    purchaseOrderRequired: boolean("purchase_order_required").notNull().default(false),

    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByStaffId: uuid("approved_by_staff_id").references(() => staffUsers.id, {
      onDelete: "set null",
    }),

    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("accounts_cafe_idx").on(t.cafeId, t.status)],
);

/**
 * Orderer: a person who places orders for an Account.
 * `authorised` is the Account's own approval of them — the whitelist.
 */
export const orderers = pgTable(
  "orderers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),

    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),

    authorised: boolean("authorised").notNull().default(false),
    isAccountAdmin: boolean("is_account_admin").notNull().default(false),

    // Spend Limit. Mandatory in practice for Account Charges.
    spendLimitCents: integer("spend_limit_cents"),
    spendLimitPeriod: spendLimitPeriod("spend_limit_period"),

    lastOrderAt: timestamp("last_order_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("orderers_email_unique").on(t.cafeId, t.email)],
);

/** Recipient: a name that goes on a box. Not someone who can order. */
export const recipients = pgTable(
  "recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    defaultDietaryNote: text("default_dietary_note"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("recipients_account_idx").on(t.accountId, t.active)],
);

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

/** Package: a priced catering item, per head or as a platter serving N. */
export const packages = pgTable(
  "packages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),

    name: text("name").notNull(),
    description: text("description"),
    category: text("category"),

    mode: pricingMode("mode").notNull(),
    priceCents: integer("price_cents").notNull(),

    /** Lead Time in days. 1 means next day. Same-day is deliberately not offered. */
    leadTimeDays: integer("lead_time_days").notNull().default(1),
    minQuantity: integer("min_quantity").notNull().default(1),

    /** How many people one unit feeds. Null until someone records it. */
    serves: integer("serves"),

    allergens: text("allergens"),
    imageUrl: text("image_url"),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("packages_cafe_idx").on(t.cafeId, t.active, t.sortOrder)],
);


/**
 * A choice within a Package: the filling in a sandwich, the marinade on a
 * skewer, which bourek. One Package, one group of choices, which is all the
 * menu needs today.
 */
export const packageChoices = pgTable(
  "package_choices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    packageId: uuid("package_id")
      .notNull()
      .references(() => packages.id, { onDelete: "cascade" }),

    /** What the customer is being asked, e.g. "Filling". */
    groupName: text("group_name").notNull(),
    name: text("name").notNull(),
    /** Added to the Package price when chosen. Usually zero. */
    priceDeltaCents: integer("price_delta_cents").notNull().default(0),

    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("package_choices_package_idx").on(t.packageId, t.sortOrder)],
);

// ---------------------------------------------------------------------------
// Slots and capacity
// ---------------------------------------------------------------------------

/** Recurring pattern that Slots are generated from. */
export const slotTemplates = pgTable(
  "slot_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    /** 0 = Sunday. */
    weekday: integer("weekday").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    capacityServes: integer("capacity_serves").notNull(),
    maxOrders: integer("max_orders").notNull(),
    /** Hours before startTime that the Cutoff falls. */
    cutoffHoursBefore: integer("cutoff_hours_before").notNull().default(18),
    active: boolean("active").notNull().default(true),
  },
  (t) => [index("slot_templates_cafe_idx").on(t.cafeId, t.weekday, t.active)],
);

/**
 * Slot: a one-hour window orders are collected or delivered in.
 * Capacity is counted in servings, because four small orders and four large
 * ones are not the same load on the kitchen.
 */
export const slots = pgTable(
  "slots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),

    serviceDate: date("service_date").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),

    capacityServes: integer("capacity_serves").notNull(),
    maxOrders: integer("max_orders").notNull(),

    /** Cutoff: after this moment the Slot cannot be ordered into. */
    cutoffAt: timestamp("cutoff_at", { withTimezone: true }).notNull(),
    /** Closed by hand, regardless of remaining capacity. */
    closed: boolean("closed").notNull().default(false),
    note: text("note"),
  },
  (t) => [
    uniqueIndex("slots_unique").on(t.cafeId, t.serviceDate, t.startTime),
    index("slots_date_idx").on(t.cafeId, t.serviceDate),
  ],
);

// ---------------------------------------------------------------------------
// Promotions
// ---------------------------------------------------------------------------

export const promoCodes = pgTable(
  "promo_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),

    code: text("code").notNull(),
    /** Which outreach this belongs to, so samples can be told from emails. */
    campaign: text("campaign"),

    discountType: discountType("discount_type").notNull().default("percent"),
    discountValue: integer("discount_value").notNull(),
    minSpendCents: integer("min_spend_cents").notNull().default(0),

    singleUsePerAccount: boolean("single_use_per_account").notNull().default(true),
    maxRedemptions: integer("max_redemptions"),
    redemptionCount: integer("redemption_count").notNull().default(0),

    validFrom: timestamp("valid_from", { withTimezone: true }),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("promo_codes_code_unique").on(t.cafeId, t.code)],
);

// ---------------------------------------------------------------------------
// Catering Orders
// ---------------------------------------------------------------------------

export const cateringOrders = pgTable(
  "catering_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),

    /** Human-readable, for the phone: "WAG-1042". */
    reference: text("reference").notNull(),

    /** Null for a one-off customer paying by card with no Account. */
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    ordererId: uuid("orderer_id").references(() => orderers.id, { onDelete: "set null" }),
    slotId: uuid("slot_id")
      .notNull()
      .references(() => slots.id, { onDelete: "restrict" }),

    status: cateringOrderStatus("status").notNull().default("pending"),
    fulfilment: fulfilmentMethod("fulfilment").notNull().default("pickup"),

    /** Captured for guests who have no Account. */
    customerName: text("customer_name"),
    customerEmail: text("customer_email"),
    customerPhone: text("customer_phone"),
    purchaseOrderRef: text("purchase_order_ref"),

    deliveryAddressLine1: text("delivery_address_line1"),
    deliverySuburb: text("delivery_suburb"),
    deliveryPostcode: text("delivery_postcode"),
    deliveryInstructions: text("delivery_instructions"),

    subtotalCents: integer("subtotal_cents").notNull().default(0),
    deliveryFeeCents: integer("delivery_fee_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    /** GST contained in totalCents, not added to it. */
    gstCents: integer("gst_cents").notNull().default(0),
    totalServes: integer("total_serves").notNull().default(0),

    promoCodeId: uuid("promo_code_id").references(() => promoCodes.id, {
      onDelete: "set null",
    }),

    paymentMethod: paymentMethod("payment_method").notNull().default("card"),
    paymentStatus: paymentStatus("payment_status").notNull().default("unpaid"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    /** The Stripe Checkout Session the customer was sent to pay on. */
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    /**
     * When the order's Payment Hold on its Slot lapses. Set while a card order
     * waits for payment, cleared once paid; null means the hold does not apply.
     */
    paymentHoldExpiresAt: timestamp("payment_hold_expires_at", { withTimezone: true }),
    depositCents: integer("deposit_cents").notNull().default(0),
    /** Card money given back so far, across every refund. Never more than was taken. */
    refundedCents: integer("refunded_cents").notNull().default(0),

    /** From the customer. */
    notes: text("notes"),
    /** Internal, printed on the Docket and Run Sheet. */
    kitchenNotes: text("kitchen_notes"),

    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** Why staff cancelled it. The Order Event holds who and when. */
    cancellationReason: text("cancellation_reason"),
    /**
     * When the Order Confirmation email went to the customer, and when the
     * New Order Alert went to the cafe. Set before sending so a duplicate
     * webhook cannot send twice; cleared again if the send fails, so the next
     * attempt retries it.
     */
    confirmationEmailedAt: timestamp("confirmation_emailed_at", { withTimezone: true }),
    cafeAlertEmailedAt: timestamp("cafe_alert_emailed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("catering_orders_reference_unique").on(t.cafeId, t.reference),
    index("catering_orders_slot_idx").on(t.slotId, t.status),
    index("catering_orders_account_idx").on(t.accountId, t.placedAt),
    uniqueIndex("catering_orders_checkout_session_unique").on(t.stripeCheckoutSessionId),
  ],
);

export const cateringOrderItems = pgTable(
  "catering_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => cateringOrders.id, { onDelete: "cascade" }),
    /** Null for a free-text line the menu does not cover. */
    packageId: uuid("package_id").references(() => packages.id, { onDelete: "set null" }),

    /** Snapshots, so history survives a price change. */
    nameSnapshot: text("name_snapshot").notNull(),
    modeSnapshot: pricingMode("mode_snapshot").notNull(),
    /** Which choice was made, e.g. "Falafel". Snapshotted like the price. */
    choiceSnapshot: text("choice_snapshot"),
    unitPriceCents: integer("unit_price_cents").notNull(),
    quantity: integer("quantity").notNull().default(1),
    serves: integer("serves").notNull().default(1),
    lineTotalCents: integer("line_total_cents").notNull(),

    /** Recipient's name, printed on this box's Label. Optional. */
    recipientName: text("recipient_name"),
    dietaryNote: text("dietary_note"),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("catering_order_items_order_idx").on(t.orderId, t.sortOrder)],
);

/**
 * Order Event: one change staff made to a Catering Order, with who made it and
 * when. A status move sets fromStatus and toStatus; a cancellation is a move to
 * "cancelled" with its reason in note; a refund sets refundCents. Rows are only
 * ever added, so they read as the order's history.
 */
export const cateringOrderEvents = pgTable(
  "catering_order_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => cateringOrders.id, { onDelete: "cascade" }),
    staffUserId: uuid("staff_user_id").references(() => staffUsers.id, { onDelete: "set null" }),

    fromStatus: cateringOrderStatus("from_status"),
    toStatus: cateringOrderStatus("to_status"),
    refundCents: integer("refund_cents"),
    /** The payment provider's id for a refund, so it can be found there. */
    refundReference: text("refund_reference"),
    note: text("note"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("catering_order_events_order_idx").on(t.orderId, t.createdAt)],
);

// ---------------------------------------------------------------------------
// Favourite Orders
// ---------------------------------------------------------------------------

export const favouriteOrders = pgTable(
  "favourite_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    ordererId: uuid("orderer_id").references(() => orderers.id, { onDelete: "set null" }),

    /** The occasion, e.g. "Monday toolbox meeting". */
    name: text("name").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("favourite_orders_account_idx").on(t.accountId)],
);

export const favouriteOrderItems = pgTable("favourite_order_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  cafeId: uuid("cafe_id")
    .notNull()
    .references(() => cafes.id, { onDelete: "cascade" }),
  favouriteOrderId: uuid("favourite_order_id")
    .notNull()
    .references(() => favouriteOrders.id, { onDelete: "cascade" }),
  packageId: uuid("package_id")
    .notNull()
    .references(() => packages.id, { onDelete: "cascade" }),
  quantity: integer("quantity").notNull().default(1),
  recipientName: text("recipient_name"),
  dietaryNote: text("dietary_note"),
  sortOrder: integer("sort_order").notNull().default(0),
});

// ---------------------------------------------------------------------------
// Enquiries and Quotes
// ---------------------------------------------------------------------------

export const enquiries = pgTable(
  "enquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),

    businessName: text("business_name"),
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    contactPhone: text("contact_phone"),

    wantedDate: date("wanted_date"),
    headcount: integer("headcount"),
    budgetCents: integer("budget_cents"),
    message: text("message"),
    dietaryNotes: text("dietary_notes"),

    status: enquiryStatus("status").notNull().default("new"),
    source: enquirySource("source").notNull().default("web"),

    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("enquiries_cafe_idx").on(t.cafeId, t.status, t.createdAt)],
);

/** Quote: a priced proposal that becomes a Catering Order when accepted. */
export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    enquiryId: uuid("enquiry_id").references(() => enquiries.id, { onDelete: "set null" }),

    reference: text("reference").notNull(),
    status: quoteStatus("status").notNull().default("draft"),

    /** Secret in the accept link. No login needed to accept. */
    token: text("token").notNull(),

    slotId: uuid("slot_id").references(() => slots.id, { onDelete: "set null" }),
    /** Hold the Slot's capacity while this quote is live. Off by default. */
    reserveCapacity: boolean("reserve_capacity").notNull().default(false),

    fulfilment: fulfilmentMethod("fulfilment").notNull().default("pickup"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    deliveryFeeCents: integer("delivery_fee_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    gstCents: integer("gst_cents").notNull().default(0),
    depositPercent: integer("deposit_percent").notNull().default(0),
    depositCents: integer("deposit_cents").notNull().default(0),

    validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    declinedAt: timestamp("declined_at", { withTimezone: true }),

    /** Set when acceptance turns this into an order. */
    cateringOrderId: uuid("catering_order_id").references(() => cateringOrders.id, {
      onDelete: "set null",
    }),

    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("quotes_token_unique").on(t.token),
    uniqueIndex("quotes_reference_unique").on(t.cafeId, t.reference),
    index("quotes_status_idx").on(t.cafeId, t.status),
  ],
);

export const quoteItems = pgTable(
  "quote_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    packageId: uuid("package_id").references(() => packages.id, { onDelete: "set null" }),

    nameSnapshot: text("name_snapshot").notNull(),
    modeSnapshot: pricingMode("mode_snapshot").notNull(),
    /** Which choice was made, e.g. "Falafel". Snapshotted like the price. */
    choiceSnapshot: text("choice_snapshot"),
    unitPriceCents: integer("unit_price_cents").notNull(),
    quantity: integer("quantity").notNull().default(1),
    serves: integer("serves").notNull().default(1),
    lineTotalCents: integer("line_total_cents").notNull(),
    dietaryNote: text("dietary_note"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("quote_items_quote_idx").on(t.quoteId, t.sortOrder)],
);

// ---------------------------------------------------------------------------
// Account Charges — counter purchases captured from a printed receipt
// ---------------------------------------------------------------------------

export const accountCharges = pgTable(
  "account_charges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** Null if staff could not identify which employee it was. */
    ordererId: uuid("orderer_id").references(() => orderers.id, { onDelete: "set null" }),

    amountCents: integer("amount_cents").notNull(),
    gstCents: integer("gst_cents").notNull().default(0),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),

    /**
     * The receipt photo is the evidence against a disputed invoice line.
     * The amount is typed by staff, never read off the image: thermal receipts
     * OCR badly and a misread would mean a wrong invoice.
     */
    receiptImageUrl: text("receipt_image_url"),
    receiptReference: text("receipt_reference"),

    capturedByStaffId: uuid("captured_by_staff_id").references(() => staffUsers.id, {
      onDelete: "set null",
    }),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),

    /** Set when the charge exceeded the Orderer's Spend Limit and was allowed anyway. */
    overLimitOverride: boolean("over_limit_override").notNull().default(false),
    overrideNote: text("override_note"),

    note: text("note"),
  },
  (t) => [
    index("account_charges_account_idx").on(t.accountId, t.occurredAt),
    index("account_charges_day_idx").on(t.cafeId, t.capturedAt),
  ],
);

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),

    reference: text("reference").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),

    status: invoiceStatus("status").notNull().default("draft"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    gstCents: integer("gst_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),

    issuedAt: timestamp("issued_at", { withTimezone: true }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** When the app last emailed it. Null if staff sent it themselves. */
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    /**
     * Who it is from, who it is to and how to pay, as they were when it was
     * issued. An issued Invoice must not change when Settings do.
     */
    parties: jsonb("parties").$type<InvoiceParties>(),

    /** Filled in once exported; QuickBooks sync is deliberately manual for now. */
    quickbooksRef: text("quickbooks_ref"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("invoices_reference_unique").on(t.cafeId, t.reference),
    index("invoices_account_idx").on(t.accountId, t.status),
  ],
);

/** One line per Catering Order or Account Charge on an invoice. */
export const invoiceLines = pgTable(
  "invoice_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),

    description: text("description").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    gstCents: integer("gst_cents").notNull().default(0),

    cateringOrderId: uuid("catering_order_id").references(() => cateringOrders.id, {
      onDelete: "set null",
    }),
    accountChargeId: uuid("account_charge_id").references(() => accountCharges.id, {
      onDelete: "set null",
    }),

    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("invoice_lines_invoice_idx").on(t.invoiceId, t.sortOrder),
    // Nothing is ever billed twice. Voiding an Invoice clears its lines' links,
    // so what was on it can be billed again.
    uniqueIndex("invoice_lines_order_unique").on(t.cateringOrderId),
    uniqueIndex("invoice_lines_charge_unique").on(t.accountChargeId),
  ],
);

// ---------------------------------------------------------------------------
// Promo redemptions — how single-use-per-Account is enforced
// ---------------------------------------------------------------------------

export const promoRedemptions = pgTable(
  "promo_redemptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cafeId: uuid("cafe_id")
      .notNull()
      .references(() => cafes.id, { onDelete: "cascade" }),
    promoCodeId: uuid("promo_code_id")
      .notNull()
      .references(() => promoCodes.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    /** Used to spot reuse by customers with no Account. */
    email: text("email"),
    cateringOrderId: uuid("catering_order_id").references(() => cateringOrders.id, {
      onDelete: "set null",
    }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("promo_redemptions_code_idx").on(t.promoCodeId, t.accountId)],
);
