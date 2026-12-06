import { and, asc, eq, gte, lte } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { type CheckoutSlot, CheckoutForm } from "@/components/checkout/checkout-form";
import { getDb } from "@/db";
import { slots } from "@/db/schema";
import { addDays, localDateString } from "@/domain/lead-time";
import { getCurrentCafe } from "@/lib/cafe";
import { loadMenu } from "@/lib/menu";
import { slotUsage } from "@/lib/place-order";

/** How far ahead the slot picker looks. */
const DAYS_SHOWN = 21;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function CheckoutPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading checkout…</p>}>
        <Checkout searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Checkout({ searchParams }: { searchParams: SearchParams }) {
  // Slot usage changes with every order, so this is always read fresh.
  await connection();
  const paymentCancelled = (await searchParams).payment === "cancelled";
  const cafe = await getCurrentCafe();
  const db = getDb();
  const today = localDateString(new Date(), cafe.timezone);

  const [menu, slotRows] = await Promise.all([
    loadMenu(db, cafe.id),
    db
      .select()
      .from(slots)
      .where(
        and(
          eq(slots.cafeId, cafe.id),
          gte(slots.serviceDate, today),
          lte(slots.serviceDate, addDays(today, DAYS_SHOWN)),
        ),
      )
      .orderBy(asc(slots.serviceDate), asc(slots.startTime)),
  ]);
  const usage = await slotUsage(db, slotRows.map((s) => s.id));

  const checkoutSlots: CheckoutSlot[] = slotRows.map((s) => ({
    id: s.id,
    serviceDate: s.serviceDate,
    startTime: s.startTime,
    endTime: s.endTime,
    capacityServes: s.capacityServes,
    maxOrders: s.maxOrders,
    cutoffAt: s.cutoffAt.toISOString(),
    closed: s.closed,
    usage: usage.get(s.id) ?? { servesBooked: 0, orderCount: 0 },
  }));

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Checkout</h1>
        <p className="text-sm text-neutral-600">
          Choose pickup or delivery and a time, and tell us who to contact.
        </p>
      </header>
      {paymentCancelled ? (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Payment was cancelled, so your order wasn&apos;t placed and nothing was charged. Your cart is still
          here when you&apos;re ready to try again.
        </p>
      ) : null}
      <CheckoutForm
        cafe={{
          name: cafe.name,
          timezone: cafe.timezone,
          gstBasisPoints: cafe.gstBasisPoints,
          addressLine1: cafe.addressLine1,
          suburb: cafe.suburb,
          rules: {
            deliveryEnabled: cafe.deliveryEnabled,
            deliveryFeeCents: cafe.deliveryFeeCents,
            deliveryFreeOverCents: cafe.deliveryFreeOverCents,
          },
          deliverySuburbs: cafe.deliverySuburbs,
        }}
        menu={menu}
        slots={checkoutSlots}
      />
    </div>
  );
}
