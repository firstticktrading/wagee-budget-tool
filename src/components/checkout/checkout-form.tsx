"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { placeOrder } from "@/app/checkout/actions";
import { type MenuPackage, resolveCart } from "@/domain/cart";
import { matchDeliverySuburb } from "@/domain/checkout";
import { earliestServiceDate } from "@/domain/lead-time";
import { formatServiceDate, formatSlotTime, quantityLabel } from "@/domain/menu-copy";
import { formatCents } from "@/domain/money";
import type { PaymentMethod } from "@/domain/orders";
import { CHECKOUT_SESSION_MINUTES } from "@/domain/payment";
import { type DeliveryRules, type FulfilmentMethod, priceOrder } from "@/domain/pricing";
import {
  type SlotUsage,
  UNAVAILABLE_MESSAGES,
  type UnavailableReason,
  slotAvailability,
} from "@/domain/slots";
import { useCart, useHydrated } from "../shop/cart-store";

export type CheckoutCafe = {
  name: string;
  timezone: string;
  gstBasisPoints: number;
  addressLine1: string | null;
  suburb: string | null;
  rules: DeliveryRules;
  deliverySuburbs: string[];
};

/** The signed-in business. Only one the cafe approved for invoicing gets a choice of how to pay. */
export type CheckoutAccount = {
  businessName: string;
  contact: { name: string; email: string; phone: string };
  mayInvoice: boolean;
  purchaseOrderRequired: boolean;
};

/** A Slot as the picker needs it: plain data, with what is already booked into it. */
export type CheckoutSlot = {
  id: string;
  serviceDate: string;
  startTime: string;
  endTime: string;
  capacityServes: number;
  maxOrders: number;
  cutoffAt: string;
  closed: boolean;
  usage: SlotUsage;
};

const subscribeNever = () => () => {};

const input =
  "field";
const sectionTitle = "section-title";

/** A day or time to pick. Muted when it can't be had, filled when it is the one chosen. */
function option(chosen: boolean, available: boolean) {
  const look = chosen
    ? "border-brand bg-brand text-white"
    : available
      ? "cursor-pointer border-neutral-300 bg-white hover:border-brand"
      : "border-neutral-200 bg-neutral-100 text-neutral-500";
  return `relative flex min-h-12 flex-col justify-center rounded-xl border py-2 text-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${look}`;
}

/** ["Tue", "8", "Dec"]. Noon UTC keeps the weekday right, as in formatServiceDate. */
function shortDate(date: string): [string, string, string] {
  const at = new Date(`${date}T12:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-AU", { ...options, timeZone: "UTC" }).format(at);
  return [part({ weekday: "short" }), part({ day: "numeric" }), part({ month: "short" })];
}

export function CheckoutForm({
  cafe,
  account,
  menu,
  slots,
}: {
  cafe: CheckoutCafe;
  account: CheckoutAccount | null;
  menu: MenuPackage[];
  slots: CheckoutSlot[];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const cart = useCart();
  // Whole minutes, so the server render and the first client render agree.
  const nowMinute = useSyncExternalStore(
    subscribeNever,
    () => Math.floor(Date.now() / 60_000),
    () => null,
  );

  const [fulfilment, setFulfilment] = useState<FulfilmentMethod>("pickup");
  const [slotId, setSlotId] = useState<string | null>(null);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<Record<string, string>>({});
  const [delivery, setDelivery] = useState({ addressLine1: "", suburb: "", postcode: "", instructions: "" });
  const [contact, setContact] = useState(account?.contact ?? { name: "", email: "", phone: "" });
  // With a choice to make, nothing is picked for them: one bills the business, the other a card.
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(account?.mayInvoice ? null : "card");
  const [purchaseOrderRef, setPurchaseOrderRef] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const { lines, dropped } = useMemo(() => resolveCart(cart, menu), [cart, menu]);
  const priced = priceOrder({ lines, fulfilment, rules: cafe.rules, gstBasisPoints: cafe.gstBasisPoints });

  const now = nowMinute === null ? null : new Date(nowMinute * 60_000);
  const earliest = now && lines.length > 0 ? earliestServiceDate(lines, now, cafe.timezone) : null;

  const availability = useMemo(() => {
    const map = new Map<string, { available: boolean; reason: UnavailableReason | null }>();
    if (!now || !earliest) return map;
    for (const s of slots) {
      map.set(
        s.id,
        slotAvailability({
          slot: { ...s, cutoffAt: new Date(s.cutoffAt) },
          usage: s.usage,
          requiredServes: priced.totalServes,
          earliestServiceDate: earliest,
          now,
        }),
      );
    }
    return map;
    // `now` is derived from nowMinute; listing it would recompute every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, nowMinute, earliest, priced.totalServes]);

  const chosenSlot = slotId && availability.get(slotId)?.available ? slots.find((s) => s.id === slotId) : undefined;

  const byDate = new Map<string, CheckoutSlot[]>();
  for (const s of slots) byDate.set(s.serviceDate, [...(byDate.get(s.serviceDate) ?? []), s]);

  const hasRoom = (date: string) => byDate.get(date)?.some((s) => availability.get(s.id)?.available) ?? false;
  // Opens on the first day with a free time, until they pick a day themselves.
  const shownDate =
    (pickedDate && byDate.has(pickedDate) ? pickedDate : null) ?? [...byDate.keys()].find(hasRoom) ?? [...byDate.keys()][0];

  if (!hydrated) return <p className="text-sm text-neutral-500">Loading your cart…</p>;

  if (lines.length === 0) {
    return (
      <div className="space-y-3">
        <p>{dropped.length > 0 ? "The items in your cart are no longer on the menu." : "Your cart is empty."}</p>
        <Link href="/" className="link">
          Back to the menu
        </Link>
      </div>
    );
  }

  const suburbOk = fulfilment === "pickup" || matchDeliverySuburb(delivery.suburb, cafe.deliverySuburbs) !== null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!chosenSlot) {
      setError("Choose a time for your order.");
      return;
    }
    if (!paymentMethod) {
      setError("Choose how to pay.");
      return;
    }
    startTransition(async () => {
      const result = await placeOrder({
        cart,
        slotId: chosenSlot.id,
        fulfilment,
        delivery: fulfilment === "delivery" ? delivery : null,
        contact,
        notes,
        recipients,
        paymentMethod,
        purchaseOrderRef: paymentMethod === "invoice" ? purchaseOrderRef : "",
      });
      if (result.ok) {
        // Off to Stripe to pay, or to the confirmed order if it is on invoice.
        // The Cart stays until the order is confirmed, so going back from
        // Stripe's page leaves it ready to try again.
        window.location.assign(result.nextUrl);
        await new Promise(() => {}); // keep the button busy while the page changes
        return;
      }
      setError(result.error);
      if (result.slotReason) {
        // Someone else may have just taken the room: fetch fresh Slot usage.
        setSlotId(null);
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-10 pb-10">
      {dropped.length > 0 ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Something in your cart is no longer on the menu and has been left out.
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className={sectionTitle}>Your order</h2>
        <ul className="card divide-y divide-neutral-200">
          {lines.map((line) => (
            <li key={line.key} className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{line.name}</p>
                  {line.choiceName ? <p className="text-sm text-neutral-600">{line.choiceName}</p> : null}
                  <p className="text-sm text-neutral-500">{quantityLabel(line.mode, line.quantity)}</p>
                </div>
                <p className="shrink-0 text-sm">{formatCents(line.unitPriceCents * line.quantity)}</p>
              </div>
              <details className="text-sm">
                <summary className="link">
                  Add names for labels (optional)
                </summary>
                <label className="mt-2 block">
                  <span className="mb-1 block text-neutral-600">
                    One name per line. Each name gets its own labelled box.
                  </span>
                  <textarea
                    rows={3}
                    value={recipients[line.key] ?? ""}
                    onChange={(e) => setRecipients({ ...recipients, [line.key]: e.target.value })}
                    className={`${input} py-2`}
                  />
                </label>
              </details>
            </li>
          ))}
        </ul>
        <Link href="/" className="link inline-block text-sm">
          Change items
        </Link>
      </section>

      <section className="space-y-3">
        <h2 className={sectionTitle}>Pickup or delivery</h2>
        <div className="grid grid-cols-2 gap-3">
          <Choice checked={fulfilment === "pickup"} onChange={() => setFulfilment("pickup")} name="fulfilment">
            <span className="font-medium">Pickup</span>
            <span className="block text-sm text-neutral-600">
              {[cafe.addressLine1, cafe.suburb].filter(Boolean).join(", ") || cafe.name}
            </span>
          </Choice>
          {cafe.rules.deliveryEnabled ? (
            <Choice checked={fulfilment === "delivery"} onChange={() => setFulfilment("delivery")} name="fulfilment">
              <span className="font-medium">Delivery</span>
              <span className="block text-sm text-neutral-600">
                {formatCents(cafe.rules.deliveryFeeCents)}, free over{" "}
                {formatCents(cafe.rules.deliveryFreeOverCents)}
              </span>
            </Choice>
          ) : null}
        </div>

        {fulfilment === "delivery" ? (
          <div className="space-y-3">
            <Field label="Street address">
              <input
                required
                autoComplete="street-address"
                value={delivery.addressLine1}
                onChange={(e) => setDelivery({ ...delivery, addressLine1: e.target.value })}
                className={input}
              />
            </Field>
            <div className="grid grid-cols-[2fr_1fr] gap-3">
              <Field label="Suburb">
                <select
                  required
                  value={delivery.suburb}
                  onChange={(e) => setDelivery({ ...delivery, suburb: e.target.value })}
                  className={input}
                >
                  <option value="">Choose&hellip;</option>
                  {cafe.deliverySuburbs.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Postcode">
                <input
                  required
                  inputMode="numeric"
                  pattern="\d{4}"
                  autoComplete="postal-code"
                  value={delivery.postcode}
                  onChange={(e) => setDelivery({ ...delivery, postcode: e.target.value })}
                  className={input}
                />
              </Field>
            </div>
            <p className="text-sm text-neutral-600">
              We deliver to {cafe.deliverySuburbs.join(", ")}. Somewhere else? Choose pickup, or
              get in touch.
            </p>
            <Field label="Delivery instructions (optional)">
              <input
                value={delivery.instructions}
                onChange={(e) => setDelivery({ ...delivery, instructions: e.target.value })}
                placeholder="Loading dock at the back, ask for reception"
                className={input}
              />
            </Field>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className={sectionTitle}>Day and time</h2>
        {earliest ? (
          <p className="text-sm text-neutral-600">
            The earliest we can serve this order is {formatServiceDate(earliest)}.
          </p>
        ) : null}
        <div className="space-y-4">
          {byDate.size > 0 ? (
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">Day</legend>
              <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
                {[...byDate.keys()].map((date) => {
                  const [weekday, day, month] = shortDate(date);
                  return (
                    <label key={date} className={`${option(date === shownDate, hasRoom(date))} w-16 shrink-0 items-center`}>
                      <input
                        type="radio"
                        name="date"
                        value={date}
                        aria-label={`${formatServiceDate(date)}${hasRoom(date) ? "" : ", no times free"}`}
                        checked={date === shownDate}
                        onChange={() => {
                          setPickedDate(date);
                          setSlotId(null);
                        }}
                        className="sr-only"
                      />
                      <span className="text-xs">{weekday}</span>
                      <span className="text-lg leading-tight font-semibold">{day}</span>
                      <span className="text-xs">{month}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          {shownDate ? (
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">Time on {formatServiceDate(shownDate)}</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {byDate.get(shownDate)?.map((s) => {
                  const a = availability.get(s.id);
                  const available = a?.available ?? false;
                  return (
                    <label key={s.id} className={`${option(slotId === s.id && available, available)} px-3`}>
                      <input
                        type="radio"
                        name="slot"
                        value={s.id}
                        disabled={!available}
                        checked={slotId === s.id}
                        onChange={() => setSlotId(s.id)}
                        className="sr-only"
                      />
                      <span className="font-medium">{formatSlotTime(s.startTime, s.endTime)}</span>
                      {!available && a?.reason ? <span>{UNAVAILABLE_MESSAGES[a.reason]}</span> : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          {slots.length === 0 ? (
            <p className="text-sm text-neutral-600">No times are open for ordering yet. Please call us.</p>
          ) : null}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className={sectionTitle}>Your details</h2>
        <Field label="Name">
          <input
            required
            autoComplete="name"
            value={contact.name}
            onChange={(e) => setContact({ ...contact, name: e.target.value })}
            className={input}
          />
        </Field>
        <Field label="Email">
          <input
            required
            type="email"
            autoComplete="email"
            value={contact.email}
            onChange={(e) => setContact({ ...contact, email: e.target.value })}
            className={input}
          />
        </Field>
        <Field label="Phone on the day">
          <input
            required
            type="tel"
            autoComplete="tel"
            value={contact.phone}
            onChange={(e) => setContact({ ...contact, phone: e.target.value })}
            className={input}
          />
        </Field>
        <Field label="Notes for the kitchen (optional)">
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Allergies, dietary needs, anything we should know"
            className={`${input} py-2`}
          />
        </Field>
      </section>

      {account?.mayInvoice ? (
        <section className="space-y-3">
          <h2 className={sectionTitle}>How to pay</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Choice checked={paymentMethod === "invoice"} onChange={() => setPaymentMethod("invoice")} name="payment">
              <span className="font-medium">Add to invoice</span>
              <span className="block text-sm text-neutral-600">
                Goes on {account.businessName}&apos;s invoice. Nothing to pay now.
              </span>
            </Choice>
            <Choice checked={paymentMethod === "card"} onChange={() => setPaymentMethod("card")} name="payment">
              <span className="font-medium">Pay now by card</span>
              <span className="block text-sm text-neutral-600">On Stripe&apos;s secure page.</span>
            </Choice>
          </div>
          {paymentMethod === "invoice" ? (
            <Field label={`Purchase order number${account.purchaseOrderRequired ? "" : " (optional)"}`}>
              <input
                required={account.purchaseOrderRequired}
                maxLength={100}
                value={purchaseOrderRef}
                onChange={(e) => setPurchaseOrderRef(e.target.value)}
                className={input}
              />
            </Field>
          ) : null}
        </section>
      ) : null}

      <section className="card space-y-4 p-4">
        <dl className="space-y-1 text-sm">
          <Row label="Subtotal" value={formatCents(priced.subtotalCents)} />
          {fulfilment === "delivery" ? (
            <Row
              label="Delivery"
              value={priced.deliveryFeeCents === 0 ? "Free" : formatCents(priced.deliveryFeeCents)}
            />
          ) : null}
          <Row label="Total" value={formatCents(priced.totalCents)} strong />
          <Row label="Includes GST" value={formatCents(priced.gstCents)} muted />
          {priced.totalServes > 0 ? <Row label="Feeds" value={`about ${priced.totalServes}`} muted /> : null}
        </dl>

        {error ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pending || !chosenSlot || !suburbOk || !paymentMethod}
          className="btn-primary min-h-12 w-full text-base"
        >
          {pending
            ? paymentMethod === "invoice"
              ? "Placing your order…"
              : "Taking you to payment…"
            : !chosenSlot
              ? "Choose a time to continue"
              : !paymentMethod
                ? "Choose how to pay"
                : `${paymentMethod === "invoice" ? "Place order on invoice" : "Pay by card"} · ${formatCents(priced.totalCents)}`}
        </button>
        {chosenSlot ? (
          <p className="text-center text-sm text-neutral-600">
            {fulfilment === "pickup" ? "Pickup" : "Delivery"} {formatServiceDate(chosenSlot.serviceDate)},{" "}
            {formatSlotTime(chosenSlot.startTime, chosenSlot.endTime)}.
            {paymentMethod === "card"
              ? ` You'll pay on Stripe's secure page, and your time is held for ${CHECKOUT_SESSION_MINUTES} minutes while you do.`
              : null}
          </p>
        ) : null}
      </section>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
    </label>
  );
}

function Choice({
  checked,
  onChange,
  name,
  children,
}: {
  checked: boolean;
  onChange: () => void;
  name: string;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`relative block cursor-pointer rounded-xl border p-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${
        checked ? "border-brand bg-brand-soft ring-1 ring-brand" : "border-neutral-300 bg-white"
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      {children}
    </label>
  );
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "text-lg font-semibold" : ""} ${muted ? "text-neutral-500" : ""}`}>
      <dt className={strong || muted ? "" : "text-neutral-600"}>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
