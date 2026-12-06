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
 * The lines that set a Catering Order's Lead Time, or an empty list when no
 * line asks for more notice than the others. Lets the cart say "the whole order
 * waits because of the Pulled Lamb" instead of leaving the customer to guess.
 */
export function leadTimeDrivers<T extends { leadTimeDays: number }>(lines: T[]): T[] {
  const longest = requiredLeadTimeDays(lines);
  const shortest = lines.reduce((s, l) => Math.min(s, l.leadTimeDays), Infinity);
  return longest > shortest ? lines.filter((l) => l.leadTimeDays === longest) : [];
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

/** The wall-clock time an instant shows in a time zone, as YYYY-MM-DDTHH:mm:ss. */
function wallClockInZone(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .formatToParts(instant)
    .reduce<Record<string, string>>((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});

  // Midnight can come back as hour 24 in some runtimes.
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}:${parts.second}`;
}

/**
 * The instant at which a wall-clock time occurs in a given zone.
 *
 * Needed for Slot cutoffs: "11am Melbourne" is a different instant in December
 * than in June, and treating the local time as UTC would put every cutoff
 * ten or eleven hours out.
 */
export function zonedWallTimeToUtc(
  date: IsoDate,
  time: string,
  timeZone: string,
): Date {
  const naive = Date.parse(`${date}T${time}Z`);
  const shownAsUtc = Date.parse(`${wallClockInZone(new Date(naive), timeZone)}Z`);
  return new Date(naive + (naive - shownAsUtc));
}
