import { describe, expect, it } from "vitest";
import {
  dayTotals,
  type DaySlot,
  findOverlap,
  normaliseTime,
  parseCloseDays,
  parseSlotOverride,
  parseSlotTemplate,
  planSlots,
  type SlotTemplate,
  slotState,
} from "./slot-templates";

const typed = {
  weekday: "1",
  startTime: "09:00",
  endTime: "10:00",
  capacityServes: "120",
  maxOrders: "4",
  cutoffHoursBefore: "18",
  active: true,
};

const template = (over: Partial<SlotTemplate> = {}): SlotTemplate => ({
  weekday: 1,
  startTime: "09:00:00",
  endTime: "10:00:00",
  capacityServes: 120,
  maxOrders: 4,
  cutoffHoursBefore: 18,
  active: true,
  ...over,
});

describe("parseSlotTemplate", () => {
  it("accepts a typical template and stores seconds", () => {
    expect(parseSlotTemplate(typed)).toEqual({ ok: true, value: template() });
  });

  it("refuses an end time at or before the start", () => {
    const r = parseSlotTemplate({ ...typed, endTime: "09:00" });
    expect(r.ok).toBe(false);
  });

  it("refuses non-whole numbers and a missing weekday", () => {
    expect(parseSlotTemplate({ ...typed, capacityServes: "12.5" }).ok).toBe(false);
    expect(parseSlotTemplate({ ...typed, maxOrders: "-1" }).ok).toBe(false);
    expect(parseSlotTemplate({ ...typed, weekday: "7" }).ok).toBe(false);
    expect(parseSlotTemplate({ ...typed, cutoffHoursBefore: "" }).ok).toBe(false);
  });
});

describe("normaliseTime", () => {
  it("pads and validates", () => {
    expect(normaliseTime("9:00")).toBe("09:00:00");
    expect(normaliseTime("13:30:00")).toBe("13:30:00");
    expect(normaliseTime("24:00")).toBeNull();
    expect(normaliseTime("noon")).toBeNull();
  });
});

describe("findOverlap", () => {
  it("finds an active template on the same day that shares time", () => {
    const other = template({ startTime: "09:30:00", endTime: "10:30:00" });
    expect(findOverlap(template(), [other])).toBe(other);
  });

  it("lets back-to-back hours, other days and inactive templates through", () => {
    expect(findOverlap(template(), [template({ startTime: "10:00:00", endTime: "11:00:00" })])).toBeNull();
    expect(findOverlap(template(), [template({ weekday: 2 })])).toBeNull();
    expect(findOverlap(template(), [template({ active: false })])).toBeNull();
    expect(findOverlap(template({ active: false }), [template()])).toBeNull();
  });
});

describe("parseSlotOverride", () => {
  it("keeps a note and the closed flag", () => {
    expect(parseSlotOverride({ capacityServes: "60", maxOrders: "2", closed: true, note: " Staff party " })).toEqual({
      ok: true,
      value: { capacityServes: 60, maxOrders: 2, closed: true, note: "Staff party" },
    });
  });

  it("stores an empty note as none", () => {
    const r = parseSlotOverride({ capacityServes: "60", maxOrders: "2", closed: false, note: "  " });
    expect(r.ok && r.value.note).toBeNull();
  });
});

describe("planSlots", () => {
  it("makes one Slot per matching weekday and skips inactive templates", () => {
    // 2026-12-07 is a Monday.
    const planned = planSlots({
      templates: [template(), template({ weekday: 3 }), template({ weekday: 1, startTime: "11:00:00", endTime: "12:00:00", active: false })],
      fromDate: "2026-12-07",
      days: 7,
      timeZone: "Australia/Melbourne",
    });
    expect(planned.map((p) => p.serviceDate)).toEqual(["2026-12-07", "2026-12-09"]);
  });

  it("puts the Cutoff the right number of hours before the local start, across daylight saving", () => {
    // Melbourne leaves daylight saving on 5 April 2026 and starts it on 4 October 2026.
    const tz = "Australia/Melbourne";
    const [summer] = planSlots({ templates: [template({ weekday: 1 })], fromDate: "2026-03-30", days: 1, timeZone: tz });
    const [winter] = planSlots({ templates: [template({ weekday: 1 })], fromDate: "2026-04-06", days: 1, timeZone: tz });
    // 9am AEDT (UTC+11) is 22:00 UTC the day before; 18 hours earlier is 04:00 UTC.
    expect(summer.cutoffAt.toISOString()).toBe("2026-03-29T04:00:00.000Z");
    // 9am AEST (UTC+10) is 23:00 UTC the day before; 18 hours earlier is 05:00 UTC.
    expect(winter.cutoffAt.toISOString()).toBe("2026-04-05T05:00:00.000Z");
  });

  it("orders Slots by date then time", () => {
    const planned = planSlots({
      templates: [template({ startTime: "12:00:00", endTime: "13:00:00" }), template()],
      fromDate: "2026-12-07",
      days: 1,
      timeZone: "Australia/Melbourne",
    });
    expect(planned.map((p) => p.startTime)).toEqual(["09:00:00", "12:00:00"]);
  });
});

describe("dayTotals", () => {
  const now = new Date("2026-12-06T00:00:00Z");
  const later = new Date("2026-12-07T00:00:00Z");
  const slot = (over: Partial<DaySlot> = {}): DaySlot => ({
    capacityServes: 120,
    maxOrders: 4,
    cutoffAt: later,
    closed: false,
    usage: { servesBooked: 0, orderCount: 0 },
    ...over,
  });

  it("adds booked servings and what is left to sell", () => {
    const totals = dayTotals(
      [slot({ usage: { servesBooked: 50, orderCount: 1 } }), slot({ usage: { servesBooked: 20, orderCount: 3 } })],
      now,
    );
    expect(totals).toEqual({ servesBooked: 70, capacityServes: 240, servesLeft: 170, ordersLeft: 4 });
  });

  it("counts nothing left in a closed Slot, one past its Cutoff, or a full one", () => {
    const totals = dayTotals(
      [
        slot({ closed: true, usage: { servesBooked: 10, orderCount: 1 } }),
        slot({ cutoffAt: now }),
        slot({ usage: { servesBooked: 30, orderCount: 4 } }),
      ],
      now,
    );
    expect(totals).toEqual({ servesBooked: 40, capacityServes: 240, servesLeft: 0, ordersLeft: 0 });
  });

  it("names each Slot's state", () => {
    expect(slotState(slot(), now)).toBe("open");
    expect(slotState(slot({ closed: true }), now)).toBe("closed");
    expect(slotState(slot({ cutoffAt: now }), now)).toBe("past_cutoff");
    expect(slotState(slot({ usage: { servesBooked: 120, orderCount: 1 } }), now)).toBe("full");
  });
});

describe("parseCloseDays", () => {
  const today = "2026-12-26";
  const parse = (fromDate: string, toDate: string) => parseCloseDays({ fromDate, toDate, note: " Break " }, today);

  it("counts both ends", () => {
    expect(parse("2026-12-26", "2027-01-10")).toEqual({
      ok: true,
      value: { fromDate: "2026-12-26", toDate: "2027-01-10", days: 16, note: "Break" },
    });
  });

  it("refuses missing, impossible, backwards, past and very long ranges", () => {
    for (const [from, to] of [
      ["2026-12-26", ""],
      ["2026-12-26", "2027-02-31"],
      ["2027-01-10", "2026-12-26"],
      ["2026-12-25", "2027-01-10"],
      ["2026-12-26", "2027-12-26"],
    ]) {
      expect(parse(from, to).ok).toBe(false);
    }
  });
});
