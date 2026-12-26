import { addDays, localDateString, zonedWallTimeToUtc, type IsoDate } from "./lead-time";

/**
 * Rules for Accounts, Authorised Orderers and Spend Limits. Nothing here
 * touches the database, so the rules can be read, and tested, in one place.
 */

export const SPEND_LIMIT_PERIODS = ["per_order", "per_day", "per_week", "per_month"] as const;
export type SpendLimitPeriod = (typeof SPEND_LIMIT_PERIODS)[number];

export const SPEND_LIMIT_PERIOD_LABELS: Record<SpendLimitPeriod, string> = {
  per_order: "per order",
  per_day: "per day",
  per_week: "per week",
  per_month: "per month",
};

export const ACCOUNT_STATUSES = ["pending", "approved", "suspended", "rejected"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  pending: "Waiting for approval",
  approved: "Approved",
  suspended: "Suspended",
  rejected: "Declined",
};

/** Payment terms the cafe may grant an Invoiced Account, in days. */
export const MAX_PAYMENT_TERMS_DAYS = 90;

/**
 * Only an approved Account that the cafe has made an Invoiced Account may be
 * billed on terms, and only through one of its Authorised Orderers. Everyone
 * else pays at checkout. A customer can never choose this for themselves: the
 * flag is set by the cafe alone.
 */
export function mayOrderOnInvoice(input: {
  accountStatus: AccountStatus;
  invoicingEnabled: boolean;
  ordererAuthorised: boolean;
}): boolean {
  return (
    input.accountStatus === "approved" && input.invoicingEnabled && input.ordererAuthorised
  );
}

/** Why an Orderer may not charge something to their Account. */
export const CHARGE_REFUSALS = [
  "account_not_approved",
  "not_invoiced_account",
  "orderer_not_authorised",
  "over_spend_limit",
  "over_credit_limit",
] as const;
export type ChargeRefusal = (typeof CHARGE_REFUSALS)[number];

export const CHARGE_REFUSAL_MESSAGES: Record<ChargeRefusal, string> = {
  account_not_approved: "This Account has not been approved by the cafe yet.",
  not_invoiced_account: "This Account pays at checkout rather than on invoice.",
  orderer_not_authorised:
    "Your Account has not authorised you to charge to its invoice. Ask your Account's admin.",
  over_spend_limit: "This would take you over your Spend Limit.",
  over_credit_limit: "This would take your Account over its credit limit with the cafe.",
};

/**
 * The moment the current Spend Limit period began, in the cafe's time zone.
 * Weeks start on Monday, as they do on an Australian timesheet. A per-order
 * limit has no period, so it returns null.
 */
export function spendPeriodStart(
  period: SpendLimitPeriod,
  now: Date,
  timeZone: string,
): Date | null {
  if (period === "per_order") return null;
  const today = localDateString(now, timeZone);
  let first: IsoDate = today;
  if (period === "per_week") {
    const [y, m, d] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
    first = addDays(today, -((weekday + 6) % 7));
  } else if (period === "per_month") {
    first = `${today.slice(0, 8)}01`;
  }
  return zonedWallTimeToUtc(first, "00:00:00", timeZone);
}

export type SpendCheck =
  | { within: true; remainingCents: number | null }
  | { within: false; limitCents: number; overByCents: number };

/**
 * Whether charging `amountCents` keeps an Orderer inside their Spend Limit.
 * `spentCents` is what they have already charged in the current period; it is
 * ignored for a per-order limit. No limit means no cap.
 */
export function checkSpendLimit(input: {
  limitCents: number | null;
  period: SpendLimitPeriod | null;
  spentCents: number;
  amountCents: number;
}): SpendCheck {
  const { limitCents, amountCents } = input;
  if (limitCents === null) return { within: true, remainingCents: null };

  const spent = input.period === "per_order" || input.period === null ? 0 : input.spentCents;
  const after = spent + amountCents;
  if (after <= limitCents) return { within: true, remainingCents: limitCents - after };
  return { within: false, limitCents, overByCents: after - limitCents };
}

/** "$50.00 per week", or "No limit". */
export function describeSpendLimit(
  limitCents: number | null,
  period: SpendLimitPeriod | null,
  format: (cents: number) => string,
): string {
  if (limitCents === null) return "No limit";
  return `${format(limitCents)} ${SPEND_LIMIT_PERIOD_LABELS[period ?? "per_order"]}`;
}

/**
 * Which way the cafe may move an Account. Approving a declined Account is
 * allowed, because people change their minds; nothing goes back to pending.
 */
export const ACCOUNT_STATUS_MOVES: Record<AccountStatus, readonly AccountStatus[]> = {
  pending: ["approved", "rejected"],
  approved: ["suspended"],
  suspended: ["approved"],
  rejected: ["approved"],
};

export function mayMoveAccount(from: AccountStatus, to: AccountStatus): boolean {
  return ACCOUNT_STATUS_MOVES[from].includes(to);
}
