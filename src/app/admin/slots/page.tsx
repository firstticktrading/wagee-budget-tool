import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CloseDaysForm, GenerateForm, SlotForm, TemplateForm } from "@/components/admin/slot-forms";
import { getDb } from "@/db";
import { addDays, localDateString } from "@/domain/lead-time";
import { formatServiceDate, formatSlotTime } from "@/domain/menu-copy";
import { dayTotals, SLOT_STATE_LABELS, type SlotState, slotState, WEEKDAY_NAMES } from "@/domain/slot-templates";
import { requireManager } from "@/lib/auth/session";
import { cafeTimezone } from "@/lib/orders/core";
import { listTemplates, slotsWithUsage } from "@/lib/slots/core";
import {
  closeDaysAction,
  deleteSlotTemplate,
  generateSlotsAction,
  saveSlotTemplate,
  updateSlotAction,
} from "./actions";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** How many days the day view shows at once. */
const DAYS_SHOWN = 7;

export default function SlotsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading slots…</p>}>
      <Slots searchParams={searchParams} />
    </Suspense>
  );
}

const STATE_STYLES: Record<SlotState, string> = {
  open: "bg-green-100 text-green-900",
  closed: "bg-red-100 text-red-900",
  past_cutoff: "bg-neutral-100 text-neutral-700",
  full: "bg-amber-100 text-amber-900",
};

const section = "card space-y-4 p-4 sm:p-5";

async function Slots({ searchParams }: { searchParams: SearchParams }) {
  // Bookings change with every order, so this is always read fresh.
  await connection();
  const staff = await requireManager();
  const db = getDb();
  const timeZone = await cafeTimezone(db, staff.cafeId);
  const today = localDateString(new Date(), timeZone);

  const requested = (await searchParams).from;
  const from = typeof requested === "string" && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : today;
  const to = addDays(from, DAYS_SHOWN - 1);
  const now = new Date();

  const [templates, daySlots] = await Promise.all([
    listTemplates(db, staff.cafeId),
    slotsWithUsage(db, staff.cafeId, from, to, now),
  ]);

  const days = new Map<string, typeof daySlots>();
  for (const s of daySlots) days.set(s.serviceDate, [...(days.get(s.serviceDate) ?? []), s]);

  return (
    <main className="space-y-6">
      <header>
        <h1 className="page-title">Slots</h1>
        <p className="mt-1 text-sm text-neutral-600">
          How much food the kitchen takes on each hour, counted in servings.
        </p>
      </header>

      <details className="card group">
        <summary className="section-title flex min-h-14 items-center justify-between gap-3 px-4 sm:px-5">
          Close for a holiday
          <span className="link text-sm group-open:hidden">Open</span>
          <span className="link hidden text-sm group-open:inline">Close</span>
        </summary>
        <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
          <p className="text-sm text-neutral-600">
            Stops new orders for every day from the first to the last. Orders already booked are kept.
          </p>
        <CloseDaysForm action={closeDaysAction} today={today} />
        </div>
      </details>

      <section className={section}>
        <div>
          <h2 className="section-title">Each day</h2>
          <p className="mt-1 text-sm text-neutral-600">
            Tap an hour to change how much it takes, or to close it. Orders already in it are kept.
          </p>
        </div>
        <nav className="flex items-center justify-between text-sm">
          <Link href={`/admin/slots?from=${addDays(from, -DAYS_SHOWN)}`} className="link flex min-h-11 items-center">
            ← Earlier
          </Link>
          {from !== today ? (
            <Link href="/admin/slots" className="link flex min-h-11 items-center">
              Today
            </Link>
          ) : null}
          <Link href={`/admin/slots?from=${addDays(from, DAYS_SHOWN)}`} className="link flex min-h-11 items-center">
            Later →
          </Link>
        </nav>

        {days.size === 0 ? (
          <p className="text-sm text-neutral-600">
            No slots between {formatServiceDate(from)} and {formatServiceDate(to)}. Generate slots
            below to open these days for orders.
          </p>
        ) : null}

        {[...days].map(([date, list]) => {
          const totals = dayTotals(list, now);
          return (
            <div key={date} className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-200 pb-1">
                <h3 className="font-medium">{formatServiceDate(date)}</h3>
                <p className="text-sm text-neutral-600">
                  {totals.servesBooked} of {totals.capacityServes} servings booked
                </p>
              </div>
              <ul className="divide-y divide-neutral-100">
                {list.map((s) => {
                  const state = slotState(s, now);
                  return (
                    <li key={s.id}>
                      <details>
                        <summary className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          <span className="w-20 font-medium">{formatSlotTime(s.startTime, s.endTime)}</span>
                          <span>
                            {s.usage.servesBooked}/{s.capacityServes} servings
                          </span>
                          <span>
                            {s.usage.orderCount}/{s.maxOrders} orders
                          </span>
                          {/* Open is the normal case, so only the exceptions get a label. */}
                          {state === "open" ? null : (
                            <span className={`badge ${STATE_STYLES[state]}`}>{SLOT_STATE_LABELS[state]}</span>
                          )}
                          {s.note ? <span className="text-xs text-neutral-500">{s.note}</span> : null}
                          <span className="link ml-auto">Edit</span>
                        </summary>
                        <SlotForm action={updateSlotAction} slot={s} />
                      </details>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>

      <details className="card group">
        <summary className="section-title flex min-h-14 items-center justify-between gap-3 px-4 sm:px-5">
          Weekly pattern
          <span className="link text-sm group-open:hidden">Open</span>
          <span className="link hidden text-sm group-open:inline">Close</span>
        </summary>
        <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
          <p className="text-sm text-neutral-600">
            The hours you usually take orders. Changes here apply only to slots you generate
            afterwards; hours already on sale keep their capacity, so change those under Each day.
          </p>
        {templates.length === 0 ? <p className="text-sm text-neutral-600">No hours set up yet.</p> : null}
        <ul className="space-y-2">
          {templates.map((t) => (
            <li key={t.id} className="border-b border-neutral-100 pb-2">
              <details>
                <summary className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="w-40 font-medium">
                    {WEEKDAY_NAMES[t.weekday]} {formatSlotTime(t.startTime, t.endTime)}
                  </span>
                  <span>{t.capacityServes} servings</span>
                  <span>{t.maxOrders} orders</span>
                  <span className="text-neutral-500">cutoff {t.cutoffHoursBefore}h before</span>
                  {t.active ? null : (
                    <span className="badge bg-neutral-100 text-neutral-700">Off</span>
                  )}
                  <span className="link ml-auto">Edit</span>
                </summary>
                <div className="space-y-2 pt-2">
                  <TemplateForm action={saveSlotTemplate} values={t} submitLabel="Save" />
                  <form action={deleteSlotTemplate}>
                    <input type="hidden" name="templateId" value={t.id} />
                    <button type="submit" className="text-xs text-red-700 underline">
                      Remove this hour from the pattern
                    </button>
                  </form>
                </div>
              </details>
            </li>
          ))}
        </ul>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Add an hour</h3>
          <TemplateForm
            action={saveSlotTemplate}
            submitLabel="Add"
            values={{
              weekday: 1,
              startTime: "09:00",
              endTime: "10:00",
              capacityServes: 120,
              maxOrders: 4,
              cutoffHoursBefore: 18,
              active: true,
            }}
          />
        </div>
        </div>
      </details>

      <details className="card group">
        <summary className="section-title flex min-h-14 items-center justify-between gap-3 px-4 sm:px-5">
          Generate slots
          <span className="link text-sm group-open:hidden">Open</span>
          <span className="link hidden text-sm group-open:inline">Close</span>
        </summary>
        <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
          <p className="text-sm text-neutral-600">
            Puts the weekly pattern on sale from today. Hours that already exist are left exactly as
            they are, so it is safe to run again.
          </p>
        <GenerateForm action={generateSlotsAction} />
        </div>
      </details>
    </main>
  );
}
