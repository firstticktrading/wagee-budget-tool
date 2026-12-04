/** Australian GST, 10%, in basis points. */
export const DEFAULT_GST_BASIS_POINTS = 1000;

/**
 * The GST *contained in* a tax-inclusive total.
 *
 * Prices in this system include GST, as is normal in Australia, so this pulls
 * the component out of a total rather than adding anything to it. At 10%, a
 * $11.00 total contains $1.00 of GST — not $1.10.
 */
export function gstContainedIn(
  totalCents: number,
  basisPoints: number = DEFAULT_GST_BASIS_POINTS,
): number {
  if (totalCents <= 0 || basisPoints <= 0) return 0;
  return Math.round((totalCents * basisPoints) / (10_000 + basisPoints));
}

const AUD = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});

/**
 * For display only. The division to dollars is the one place a float is
 * acceptable, because nothing is computed from the result.
 */
export function formatCents(cents: number): string {
  return AUD.format(cents / 100);
}

/**
 * Parses what a person typed into a price field.
 *
 * Done on the string rather than with parseFloat, because 9.95 * 100 is
 * 994.9999999999999 in binary floating point and prices must not depend on
 * which way that rounds.
 *
 * Returns null for anything that is not a sensible amount, so a caller can
 * tell "nothing entered" from "zero".
 */
export function parseDollarsToCents(input: string): number | null {
  const cleaned = input.trim().replace(/[$,\s]/g, "");
  if (cleaned === "") return null;
  if (!/^-?\d*(\.\d*)?$/.test(cleaned)) return null;
  if (cleaned.startsWith("-")) return null;

  const [whole = "0", fraction = ""] = cleaned.split(".");
  if (fraction.length > 2) return null;

  const dollars = whole === "" ? 0 : Number(whole);
  const cents = Number(fraction.padEnd(2, "0") || "0");
  if (!Number.isFinite(dollars) || !Number.isFinite(cents)) return null;

  return dollars * 100 + cents;
}

/** Cents as a plain editable number, e.g. 950 becomes "9.50". */
export function centsToDollarInput(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
