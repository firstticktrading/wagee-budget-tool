import { parseDollarsToCents } from "./money";

/**
 * The cafe-level values the owner edits at /admin/settings, and the rules for
 * what may be saved. Kept here, away from the form and the database, so the
 * rules can be tested on their own and shared by server and client code.
 */

export const AUSTRALIAN_STATES = ["VIC", "NSW", "QLD", "SA", "WA", "TAS", "NT", "ACT"] as const;

/** The zones a cafe in Australia can be in. */
export const AUSTRALIAN_TIMEZONES = [
  "Australia/Melbourne",
  "Australia/Sydney",
  "Australia/Brisbane",
  "Australia/Adelaide",
  "Australia/Perth",
  "Australia/Hobart",
  "Australia/Darwin",
  "Australia/Lord_Howe",
  "Australia/Broken_Hill",
  "Australia/Eucla",
] as const;

/** What the form posts: every field arrives as text. */
export type CafeSettingsInput = {
  name: string;
  email: string;
  phone: string;
  addressLine1: string;
  suburb: string;
  state: string;
  postcode: string;
  abn: string;
  timezone: string;
  deliveryEnabled: boolean;
  deliveryFee: string;
  deliveryFreeOver: string;
  deliverySuburbs: string;
  quoteValidDays: string;
  orderPrefix: string;
  invoicePaymentDetails: string;
};

/** What is written to the cafes row. */
export type CafeSettings = {
  name: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  abn: string | null;
  timezone: string;
  deliveryEnabled: boolean;
  deliveryFeeCents: number;
  deliveryFreeOverCents: number;
  deliverySuburbs: string[];
  quoteValidDays: number;
  /** Kept in the cafe's branding; null means "use the slug's initials". */
  orderPrefix: string | null;
  invoicePaymentDetails: string | null;
};

export type CafeSettingsResult =
  | { ok: true; settings: CafeSettings }
  | { ok: false; error: string };

const MAX_CENTS = 100_000_00; // $100,000: well past any real fee or threshold.

const blankToNull = (v: string) => {
  const t = v.trim();
  return t === "" ? null : t;
};

/**
 * One suburb per line (commas work too). Blank lines are dropped, spacing is
 * tidied, and a suburb typed twice is kept once, whatever its capitals.
 */
export function parseSuburbList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n,]/)) {
    const suburb = raw.trim().replace(/\s+/g, " ");
    if (suburb === "") continue;
    const key = suburb.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(suburb);
  }
  return out;
}

/**
 * An ABN is 11 digits with a checksum: take one from the first digit, weight
 * the digits, and the sum divides by 89. Returns it spaced the way the ABR
 * shows it ("51 824 753 556"), or null when it is not a valid ABN.
 */
export function normaliseAbn(input: string): string | null {
  const digits = input.replace(/\s/g, "");
  if (!/^\d{11}$/.test(digits)) return null;
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const sum = digits
    .split("")
    .map(Number)
    .reduce((acc, d, i) => acc + (i === 0 ? d - 1 : d) * weights[i], 0);
  if (sum % 89 !== 0) return null;
  return `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
}

function isTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-AU", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function money(input: string, what: string): number | string {
  if (input.trim().startsWith("-")) return `${what} can't be negative.`;
  const cents = parseDollarsToCents(input);
  if (cents === null) return `Enter ${what.toLowerCase()} as an amount like 15.00.`;
  if (cents > MAX_CENTS) return `${what} looks too large. Check the amount.`;
  return cents;
}

/** Checks what the owner typed. The first problem found is returned in plain words. */
export function parseCafeSettings(input: CafeSettingsInput): CafeSettingsResult {
  const fail = (error: string): CafeSettingsResult => ({ ok: false, error });

  const name = input.name.trim();
  if (name === "") return fail("Give the cafe a name.");

  const email = blankToNull(input.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail("That contact email doesn't look right.");
  }

  const phone = blankToNull(input.phone);
  if (phone && !/^\+?[\d\s()-]{8,20}$/.test(phone)) {
    return fail("That phone number doesn't look right.");
  }

  const state = blankToNull(input.state);
  if (state && !(AUSTRALIAN_STATES as readonly string[]).includes(state)) {
    return fail("Pick a state from the list.");
  }

  const postcode = blankToNull(input.postcode);
  if (postcode && !/^\d{4}$/.test(postcode)) return fail("A postcode is four digits.");

  let abn: string | null = null;
  if (input.abn.trim() !== "") {
    abn = normaliseAbn(input.abn);
    if (!abn) return fail("That ABN isn't valid. It should be 11 digits.");
  }

  const timezone = input.timezone.trim();
  if (!isTimezone(timezone)) return fail("Pick a timezone from the list.");

  const deliveryFeeCents = money(input.deliveryFee, "The delivery fee");
  if (typeof deliveryFeeCents === "string") return fail(deliveryFeeCents);

  const deliveryFreeOverCents = money(input.deliveryFreeOver, "The free-delivery amount");
  if (typeof deliveryFreeOverCents === "string") return fail(deliveryFreeOverCents);

  const deliverySuburbs = parseSuburbList(input.deliverySuburbs);
  if (input.deliveryEnabled && deliverySuburbs.length === 0) {
    return fail("Add at least one suburb you deliver to, or turn delivery off.");
  }
  if (deliverySuburbs.some((s) => s.length > 60)) {
    return fail("One of the suburbs is too long. Put one suburb on each line.");
  }

  const days = input.quoteValidDays.trim();
  const quoteValidDays = Number(days);
  if (days === "" || !Number.isInteger(quoteValidDays) || quoteValidDays < 1 || quoteValidDays > 90) {
    return fail("Quotes must stay open for a whole number of days, from 1 to 90.");
  }

  const orderPrefix = blankToNull(input.orderPrefix)?.toUpperCase() ?? null;
  if (orderPrefix && !/^[A-Z0-9]{1,6}$/.test(orderPrefix)) {
    return fail("The order number prefix is up to 6 letters or digits, like MS.");
  }

  const invoicePaymentDetails = blankToNull(input.invoicePaymentDetails);
  if (invoicePaymentDetails && invoicePaymentDetails.length > 500) {
    return fail("Keep how to pay an invoice under 500 characters.");
  }

  return {
    ok: true,
    settings: {
      name,
      email,
      phone,
      addressLine1: blankToNull(input.addressLine1),
      suburb: blankToNull(input.suburb),
      state,
      postcode,
      abn,
      timezone,
      deliveryEnabled: input.deliveryEnabled,
      deliveryFeeCents,
      deliveryFreeOverCents,
      deliverySuburbs,
      quoteValidDays,
      orderPrefix,
      invoicePaymentDetails,
    },
  };
}
