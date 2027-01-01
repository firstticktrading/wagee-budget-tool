import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { getDb } from "@/db";
import { localDateString } from "@/domain/lead-time";
import { formatServiceDate, formatSlotTime } from "@/domain/menu-copy";
import { formatCents } from "@/domain/money";
import {
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  STATUS_FILTERS,
  STATUS_FILTER_LABELS,
  awaitingPayment,
  parseOrderFilters,
  statusLabel,
  type CateringOrderStatus,
} from "@/domain/orders";
import { requireStaff } from "@/lib/auth/session";
import { cafeTimezone, listOrders, slotsOn } from "@/lib/orders/core";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading orders…</p>}>
      <OrderList searchParams={searchParams} />
    </Suspense>
  );
}

const STATUS_STYLES: Partial<Record<CateringOrderStatus, string>> = {
  pending: "bg-amber-100 text-amber-900",
  confirmed: "bg-sky-100 text-sky-900",
  in_production: "bg-violet-100 text-violet-900",
  ready: "bg-green-100 text-green-900",
  fulfilled: "bg-neutral-100 text-neutral-700",
  cancelled: "bg-red-100 text-red-900 line-through",
};

async function OrderList({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const staff = await requireStaff();
  const filters = parseOrderFilters(await searchParams);
  const db = getDb();
  const today = localDateString(new Date(), await cafeTimezone(db, staff.cafeId));

  const [orders, daySlots] = await Promise.all([
    listOrders(db, staff.cafeId, filters, today),
    filters.date ? slotsOn(db, staff.cafeId, filters.date) : Promise.resolve([]),
  ]);

  // Grouped by day, so a week of orders reads like a diary.
  const days = new Map<string, typeof orders>();
  for (const o of orders) days.set(o.serviceDate, [...(days.get(o.serviceDate) ?? []), o]);

  const filtered =
    filters.when !== "upcoming" || Boolean(filters.date) || filters.status !== STATUS_FILTERS[0] || Boolean(filters.payment);
  const select = "field w-auto";

  return (
    <main className="space-y-6">
      <AutoRefresh seconds={30} />
      <header>
        <h1 className="page-title">Orders</h1>
        <p className="mt-1 text-sm text-neutral-600">
          By the day they go out. New orders appear on their own.
        </p>
      </header>

      {/* A plain GET form: the filters live in the address, so a view can be bookmarked. */}
      <details open={filtered} className="card">
        <summary className="link flex min-h-11 items-center px-4 text-sm">Filter orders</summary>
        <form className="flex flex-wrap items-end gap-3 px-4 pb-4">
          <label className="space-y-1 text-sm">
            <span className="block font-medium">Show</span>
            <select name="when" defaultValue={filters.when} className={select}>
              <option value="upcoming">Today and later</option>
              <option value="past">Earlier days</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium">Or one day</span>
            <input type="date" name="date" defaultValue={filters.date ?? ""} className={select} />
          </label>
          {filters.date && (
            <label className="space-y-1 text-sm">
              <span className="block font-medium">Slot</span>
              <select name="slot" defaultValue={filters.slot ?? ""} className={select}>
                <option value="">Any</option>
                {daySlots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatSlotTime(s.startTime, s.endTime)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="space-y-1 text-sm">
            <span className="block font-medium">Status</span>
            <select name="status" defaultValue={filters.status} className={select}>
              {STATUS_FILTERS.map((s) => (
                <option key={s} value={s}>
                  {STATUS_FILTER_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium">Payment</span>
            <select name="payment" defaultValue={filters.payment ?? ""} className={select}>
              <option value="">Any</option>
              {PAYMENT_STATUSES.map((p) => (
                <option key={p} value={p}>
                  {PAYMENT_STATUS_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="btn-primary"
          >
            Filter
          </button>
          <Link href="/admin/orders" className="link flex min-h-11 items-center text-sm">
            Clear
          </Link>
        </form>
      </details>

      {orders.length === 0 && (
        <p className="text-sm text-neutral-500">No orders match. Try clearing the filters.</p>
      )}

      {[...days].map(([day, group]) => (
        <section key={day} className="space-y-2">
          <h2 className="section-title">
            {day === today ? "Today, " : ""}
            {formatServiceDate(day)} ({group.length})
          </h2>
          <ul className="card overflow-hidden divide-y divide-neutral-200">
            {group.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/admin/orders/${o.id}`}
                  className="block p-4 hover:bg-neutral-50"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="truncate font-semibold">{o.businessName ?? o.customerName ?? "No name"}</span>
                    {awaitingPayment(o) ? (
                      <span className="badge shrink-0 bg-neutral-100 text-neutral-700">Awaiting payment</span>
                    ) : (
                      <span className={`badge shrink-0 ${STATUS_STYLES[o.status] ?? ""}`}>
                        {statusLabel(o.status, o.fulfilment)}
                      </span>
                    )}
                  </span>
                  <span className="block text-sm text-neutral-700">
                    {formatSlotTime(o.startTime, o.endTime)} · {o.fulfilment === "delivery" ? "Delivery" : "Pickup"} ·{" "}
                    {o.totalServes} servings
                  </span>
                  <span className="block text-sm text-neutral-500">
                    {o.reference} · {formatCents(o.totalCents)} ·{" "}
                    {o.paymentMethod === "invoice" ? "Invoice" : PAYMENT_STATUS_LABELS[o.paymentStatus]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
