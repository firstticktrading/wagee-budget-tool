import { addDays, type IsoDate, zonedWallTimeToUtc } from "./lead-time";
import type { SlotUsage } from "./slots";

/**
 * The rules behind the slots editor: what a valid Slot Template is, which Slots
 * a set of templates produces, and how a day's Capacity adds up.
 *
 * Slots are generated from templates and then live on their own. Editing a
 * template never reaches back into Slots that already exist: an order may
 * already be booked into them, and the kitchen may have changed one by hand.
 */

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** How far ahead the editor offers to generate Slots, in days. */
export const DEFAULT_GENERATE_DAYS = 28;
export const MAX_GENERATE_DAYS = 120;

export type SlotTemplate = {
  /** 0 = Sunday. */
  weekday: number;
  /** HH:MM:SS, in the cafe's own time zone. */
  startTime: string;
  endTime: string;
  capacityServes: number;
  maxOrders: number;
  cutoffHoursBefore: number;
  active: boolean;
};

/** What the template form sends, as typed. */
export type SlotTemplateInput = {
  weekday: string;
  startTime: string;
  endTime: string;
  capacityServes: string;
  maxOrders: string;
  cutoffHoursBefore: string;
  active: boolean;
};

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** A whole number typed into a form, or null when it is not one. */
export function parseWholeNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) ? n : null;
}

/** "9:00", "09:00" or "09:00:00" as HH:MM:SS, or null. */
export function normaliseTime(text: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const [h, min, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? "0")];
  if (h > 23 || min > 59 || s > 59) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(min)}:${pad(s)}`;
}

/** Capacity numbers shared by templates and single-Slot overrides. */
function parseCapacity(
  capacityServes: string,
  maxOrders: string,
): ParseResult<{ capacityServes: number; maxOrders: number }> {
  const serves = parseWholeNumber(capacityServes);
  if (serves === null) return { ok: false, error: "Servings must be a whole number, like 120." };
  if (serves > 10_000) return { ok: false, error: "Servings looks too high. Check the number." };
  const orders = parseWholeNumber(maxOrders);
  if (orders === null) return { ok: false, error: "Orders must be a whole number, like 4." };
  if (orders > 500) return { ok: false, error: "Orders looks too high. Check the number." };
  return { ok: true, value: { capacityServes: serves, maxOrders: orders } };
}

export function parseSlotTemplate(input: SlotTemplateInput): ParseResult<SlotTemplate> {
  const weekday = parseWholeNumber(input.weekday);
  if (weekday === null || weekday > 6) return { ok: false, error: "Choose a day of the week." };

  const startTime = normaliseTime(input.startTime);
  const endTime = normaliseTime(input.endTime);
  if (!startTime || !endTime) return { ok: false, error: "Enter a start and end time, like 9:00 and 10:00." };
  if (endTime <= startTime) return { ok: false, error: "The end time must be after the start time." };

  const capacity = parseCapacity(input.capacityServes, input.maxOrders);
  if (!capacity.ok) return capacity;

  const cutoff = parseWholeNumber(input.cutoffHoursBefore);
  if (cutoff === null) return { ok: false, error: "Cutoff must be a whole number of hours, like 18." };
  if (cutoff > 24 * 14) return { ok: false, error: "Cutoff can be at most two weeks (336 hours) before." };

  return {
    ok: true,
    value: { weekday, startTime, endTime, ...capacity.value, cutoffHoursBefore: cutoff, active: input.active },
  };
}

/**
 * Two active templates on the same weekday may not overlap: the kitchen would
 * be promising the same hour twice. Returns the clash, if any.
 */
export function findOverlap<T extends Pick<SlotTemplate, "weekday" | "startTime" | "endTime" | "active">>(
  candidate: T,
  others: T[],
): T | null {
  if (!candidate.active) return null;
  return (
    others.find(
      (o) =>
        o.active &&
        o.weekday === candidate.weekday &&
        o.startTime < candidate.endTime &&
        candidate.startTime < o.endTime,
    ) ?? null
  );
}

/** What the single-Slot form sends, as typed. */
export type SlotOverrideInput = {
  capacityServes: string;
  maxOrders: string;
  closed: boolean;
  note: string;
};

export type SlotOverride = {
  capacityServes: number;
  maxOrders: number;
  closed: boolean;
  note: string | null;
};

export function parseSlotOverride(input: SlotOverrideInput): ParseResult<SlotOverride> {
  const capacity = parseCapacity(input.capacityServes, input.maxOrders);
  if (!capacity.ok) return capacity;
  const note = input.note.trim();
  if (note.length > 200) return { ok: false, error: "Keep the note under 200 characters." };
  return { ok: true, value: { ...capacity.value, closed: input.closed, note: note || null } };
}

/** What the close-days form sends, as typed. */
export type CloseDaysInput = { fromDate: string; toDate: string; note: string };
export type CloseDays = { fromDate: IsoDate; toDate: IsoDate; days: number; note: string | null };

/** A real calendar date, so "2027-02-31" is refused rather than rolled over. */
function parseDate(text: string): IsoDate | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : null;
}

/** Checks a run of days to close or reopen, both ends included. */
export function parseCloseDays(input: CloseDaysInput, today: IsoDate): ParseResult<CloseDays> {
  const fromDate = parseDate(input.fromDate);
  const toDate = parseDate(input.toDate);
  if (!fromDate || !toDate) return { ok: false, error: "Choose a first and last day." };
  if (toDate < fromDate) return { ok: false, error: "The last day must be on or after the first day." };
  if (fromDate < today) return { ok: false, error: "The first day can't be in the past." };
  const days = Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000) + 1;
  if (days > MAX_GENERATE_DAYS) {
    return { ok: false, error: `Choose at most ${MAX_GENERATE_DAYS} days at a time.` };
  }
  const note = input.note.trim();
  if (note.length > 200) return { ok: false, error: "Keep the note under 200 characters." };
  return { ok: true, value: { fromDate, toDate, days, note: note || null } };
}

/** The weekday of a calendar date, 0 = Sunday. */
export function weekdayOf(date: IsoDate): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export type PlannedSlot = {
  serviceDate: IsoDate;
  startTime: string;
  endTime: string;
  capacityServes: number;
  maxOrders: number;
  cutoffAt: Date;
};

/**
 * The Slots the active templates produce for `days` days from `fromDate`.
 * The Cutoff is worked out from the wall-clock start in the cafe's time zone,
 * so it stays right on either side of a daylight-saving change.
 */
export function planSlots(input: {
  templates: SlotTemplate[];
  fromDate: IsoDate;
  days: number;
  timeZone: string;
}): PlannedSlot[] {
  const planned: PlannedSlot[] = [];
  for (let offset = 0; offset < input.days; offset++) {
    const serviceDate = addDays(input.fromDate, offset);
    const weekday = weekdayOf(serviceDate);
    for (const t of input.templates) {
      if (!t.active || t.weekday !== weekday) continue;
      const startsAt = zonedWallTimeToUtc(serviceDate, t.startTime, input.timeZone);
      planned.push({
        serviceDate,
        startTime: t.startTime,
        endTime: t.endTime,
        capacityServes: t.capacityServes,
        maxOrders: t.maxOrders,
        cutoffAt: new Date(startsAt.getTime() - t.cutoffHoursBefore * 3_600_000),
      });
    }
  }
  return planned.sort((a, b) =>
    a.serviceDate === b.serviceDate ? a.startTime.localeCompare(b.startTime) : a.serviceDate.localeCompare(b.serviceDate),
  );
}

/** Where a Slot stands for the kitchen, as the day view shows it. */
export type SlotState = "open" | "closed" | "past_cutoff" | "full";

export const SLOT_STATE_LABELS: Record<SlotState, string> = {
  open: "Taking orders",
  closed: "Closed",
  past_cutoff: "Orders closed",
  full: "Fully booked",
};

export type DaySlot = {
  capacityServes: number;
  maxOrders: number;
  cutoffAt: Date;
  closed: boolean;
  usage: SlotUsage;
};

export function slotState(slot: DaySlot, now: Date): SlotState {
  if (slot.closed) return "closed";
  if (now >= slot.cutoffAt) return "past_cutoff";
  if (slot.usage.orderCount >= slot.maxOrders || slot.usage.servesBooked >= slot.capacityServes) return "full";
  return "open";
}

export type DayTotals = {
  servesBooked: number;
  capacityServes: number;
  /** Servings that can still be sold: only Slots still taking orders count. */
  servesLeft: number;
  /** Orders that can still be taken, on the same terms. */
  ordersLeft: number;
};

/**
 * A day's booked servings against its Capacity. "Left" counts only Slots a
 * customer could still order into, so a closed Slot or one past its Cutoff adds
 * nothing, however empty it is.
 */
export function dayTotals(daySlots: DaySlot[], now: Date): DayTotals {
  let servesBooked = 0;
  let capacityServes = 0;
  let servesLeft = 0;
  let ordersLeft = 0;
  for (const s of daySlots) {
    servesBooked += s.usage.servesBooked;
    if (s.closed) continue;
    capacityServes += s.capacityServes;
    if (slotState(s, now) !== "open") continue;
    servesLeft += Math.max(0, s.capacityServes - s.usage.servesBooked);
    ordersLeft += Math.max(0, s.maxOrders - s.usage.orderCount);
  }
  return { servesBooked, capacityServes, servesLeft, ordersLeft };
}
