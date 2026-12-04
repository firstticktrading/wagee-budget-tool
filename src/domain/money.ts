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
