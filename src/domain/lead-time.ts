/**
 * Lead times are counted in whole days in the cafe's own time zone, because
 * "two days' notice" is a calendar promise, not a 48-hour one.
 */

/** A calendar date as YYYY-MM-DD. */
export type IsoDate = string;

/** Today's date where the cafe is, which is not necessarily today in UTC. */
export function localDateString(instant: Date, timeZone: string): IsoDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  return shifted.toISOString().slice(0, 10);
}

/**
 * A Catering Order inherits the longest Lead Time of the Packages in it: if one
 * item needs three days, the whole order needs three days.
 */
export function requiredLeadTimeDays(lines: { leadTimeDays: number }[]): number {
  return lines.reduce((longest, line) => Math.max(longest, line.leadTimeDays), 0);
}

/**
 * The earliest date this cart could be served. Same-day is deliberately never
 * offered, so a Package with a lead time of zero still means tomorrow.
 */
export function earliestServiceDate(
  lines: { leadTimeDays: number }[],
  now: Date,
  timeZone: string,
): IsoDate {
  const days = Math.max(1, requiredLeadTimeDays(lines));
  return addDays(localDateString(now, timeZone), days);
}
