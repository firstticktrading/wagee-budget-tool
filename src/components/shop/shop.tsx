"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  type CartEntry,
  type MenuPackage,
  addToCart,
  entryKey,
  parseStoredCart,
  removeFromCart,
  resolveCart,
  setQuantity,
} from "@/domain/cart";
import { type IsoDate, earliestServiceDate, leadTimeDrivers } from "@/domain/lead-time";
import { priceLabel, quantityLabel, servesLabel } from "@/domain/menu-copy";
import { formatCents } from "@/domain/money";
import { type DeliveryRules, priceOrder } from "@/domain/pricing";

export type ShopCafe = {
  name: string;
  timezone: string;
  gstBasisPoints: number;
  rules: DeliveryRules;
};

const STORAGE_KEY = "cart:v1";

// The cart lives in localStorage and is read through useSyncExternalStore, so
// the server render (an empty cart) and the first client render agree, and the
// real cart appears straight after hydration.
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedCart: CartEntry[] = [];

function readCart(): CartEntry[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedCart = parseStoredCart(raw);
  }
  return cachedCart;
}

function writeCart(next: CartEntry[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

const EMPTY_CART: CartEntry[] = [];
const subscribeNever = () => () => {};

function formatServiceDate(date: IsoDate): string {
  // Noon UTC keeps the weekday right in every time zone; only a calendar date is shown.
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

export function Shop({ cafe, menu }: { cafe: ShopCafe; menu: MenuPackage[] }) {
  const cart = useSyncExternalStore(subscribe, readCart, () => EMPTY_CART);
  const now = useSyncExternalStore(
    subscribeNever,
    () => Math.floor(Date.now() / 60_000),
    () => null,
  );
  const [open, setOpen] = useState(false);

  const { lines, dropped } = useMemo(() => resolveCart(cart, menu), [cart, menu]);

  const priced = priceOrder({
    lines,
    fulfilment: "pickup",
    rules: cafe.rules,
    gstBasisPoints: cafe.gstBasisPoints,
  });

  const drivers = leadTimeDrivers(lines);
  const earliest =
    lines.length > 0 && now !== null
      ? earliestServiceDate(lines, new Date(now * 60_000), cafe.timezone)
      : null;

  const byCategory = new Map<string, MenuPackage[]>();
  for (const pkg of menu) {
    const key = pkg.category ?? "More";
    byCategory.set(key, [...(byCategory.get(key) ?? []), pkg]);
  }

  const itemCount = lines.length;

  return (
    <>
      <div className="space-y-10 pb-28">
        {[...byCategory.entries()].map(([category, items]) => (
          <section key={category} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              {category}
            </h2>
            <ul className="space-y-3">
              {items.map((pkg) => (
                <PackageCard
                  key={pkg.id}
                  pkg={pkg}
                  onAdd={(entry) => writeCart(addToCart(cart, entry, menu))}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      {itemCount > 0 || dropped.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-neutral-200 bg-white shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
          <div className="mx-auto w-full max-w-2xl px-4 py-3">
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-neutral-900 px-4 text-left text-white"
            >
              <span className="font-medium">
                Cart &middot; {itemCount} {itemCount === 1 ? "item" : "items"}
              </span>
              <span className="font-semibold">{formatCents(priced.totalCents)}</span>
            </button>

            {open ? (
              <div className="mt-3 max-h-[60vh] space-y-4 overflow-y-auto pb-1">
                {dropped.length > 0 ? (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    {dropped.length === 1
                      ? "An item in your cart is no longer on the menu and was removed."
                      : `${dropped.length} items in your cart are no longer on the menu and were removed.`}{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => {
                        const gone = new Set(dropped.map(entryKey));
                        writeCart(cart.filter((e) => !gone.has(entryKey(e))));
                      }}
                    >
                      Dismiss
                    </button>
                  </p>
                ) : null}

                <ul className="divide-y divide-neutral-200">
                  {lines.map((line) => (
                    <li key={line.key} className="space-y-2 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium">{line.name}</p>
                          {line.choiceName ? (
                            <p className="text-sm text-neutral-600">{line.choiceName}</p>
                          ) : null}
                          <p className="text-sm text-neutral-500">
                            {quantityLabel(line.mode, line.quantity)}
                            {line.minQuantity > 1 ? ` · minimum ${line.minQuantity}` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => writeCart(removeFromCart(cart, line.key))}
                          className="min-h-11 shrink-0 px-2 text-sm text-neutral-600 underline"
                        >
                          Remove
                        </button>
                      </div>
                      <Stepper
                        quantity={line.quantity}
                        min={line.minQuantity}
                        onChange={(q) => writeCart(setQuantity(cart, line.key, q, menu))}
                        decreaseLabel={
                          line.quantity - 1 < line.minQuantity
                            ? `Remove ${line.name}`
                            : `One fewer ${line.name}`
                        }
                        increaseLabel={`One more ${line.name}`}
                      />
                    </li>
                  ))}
                </ul>

                {earliest ? (
                  <div className="rounded-lg bg-neutral-100 px-3 py-2 text-sm">
                    <p>
                      Earliest we can serve this order:{" "}
                      <strong>{formatServiceDate(earliest)}</strong>
                    </p>
                    {drivers.length > 0 ? (
                      <p className="mt-1 text-neutral-600">
                        {drivers.map((d) => d.name).join(", ")} needs{" "}
                        {drivers[0].leadTimeDays}{" "}
                        {drivers[0].leadTimeDays === 1 ? "day’s" : "days’"} notice, and the whole order
                        waits for it.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-neutral-600">Subtotal</dt>
                    <dd>{formatCents(priced.subtotalCents)}</dd>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <dt>Total</dt>
                    <dd>{formatCents(priced.totalCents)}</dd>
                  </div>
                  <div className="flex justify-between text-neutral-500">
                    <dt>Includes GST</dt>
                    <dd>{formatCents(priced.gstCents)}</dd>
                  </div>
                  {priced.totalServes > 0 ? (
                    <div className="flex justify-between text-neutral-500">
                      <dt>Feeds</dt>
                      <dd>about {priced.totalServes}</dd>
                    </div>
                  ) : null}
                </dl>
                <p className="text-xs text-neutral-500">
                  Delivery and any {cafe.name} fees are worked out at checkout.
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

function PackageCard({
  pkg,
  onAdd,
}: {
  pkg: MenuPackage;
  onAdd: (entry: CartEntry) => void;
}) {
  const [choiceId, setChoiceId] = useState("");
  const [quantity, setQuantityState] = useState(pkg.minQuantity);

  const needsChoice = pkg.choices.length > 0;
  const serves = servesLabel(pkg);
  const groupName = pkg.choices[0]?.groupName ?? "Choice";

  return (
    <li className="space-y-3 rounded-xl border border-neutral-200 p-4">
      <div className="space-y-1">
        <h3 className="font-medium">{pkg.name}</h3>
        <p className="text-sm font-medium">
          {priceLabel(pkg)}
          {serves ? <span className="font-normal text-neutral-600"> &middot; {serves}</span> : null}
        </p>
        {pkg.description ? (
          <p className="text-sm text-neutral-600">{pkg.description}</p>
        ) : null}
        {pkg.allergens ? (
          <p className="text-xs text-neutral-500">Allergens: {pkg.allergens}</p>
        ) : null}
        <p className="text-xs text-neutral-500">
          {pkg.leadTimeDays} {pkg.leadTimeDays === 1 ? "day’s" : "days’"} notice
          {pkg.minQuantity > 1 ? ` · minimum ${quantityLabel(pkg.mode, pkg.minQuantity)}` : ""}
        </p>
      </div>

      {needsChoice ? (
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{groupName}</span>
          <select
            value={choiceId}
            onChange={(e) => setChoiceId(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3"
          >
            <option value="">Choose&hellip;</option>
            {pkg.choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.priceDeltaCents !== 0
                  ? ` (${c.priceDeltaCents > 0 ? "+" : "-"}${formatCents(Math.abs(c.priceDeltaCents))})`
                  : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Stepper
          quantity={quantity}
          min={pkg.minQuantity}
          onChange={(q) => setQuantityState(Math.max(pkg.minQuantity, q))}
          decreaseLabel={`One fewer ${pkg.name}`}
          increaseLabel={`One more ${pkg.name}`}
          unit={quantityLabel(pkg.mode, quantity)}
        />
        <button
          type="button"
          disabled={needsChoice && choiceId === ""}
          onClick={() => {
            onAdd({ packageId: pkg.id, choiceId: needsChoice ? choiceId : null, quantity });
            setQuantityState(pkg.minQuantity);
            setChoiceId("");
          }}
          className="min-h-11 rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white disabled:bg-neutral-300"
        >
          Add to cart
        </button>
      </div>
    </li>
  );
}

function Stepper({
  quantity,
  min,
  onChange,
  decreaseLabel,
  increaseLabel,
  unit,
}: {
  quantity: number;
  min: number;
  onChange: (quantity: number) => void;
  decreaseLabel: string;
  increaseLabel: string;
  unit?: string;
}) {
  const button =
    "flex size-11 items-center justify-center rounded-lg border border-neutral-300 text-lg disabled:opacity-40";
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={decreaseLabel}
        // In the card the stepper stops at the minimum; in the cart, going
        // below it removes the line (see setQuantity).
        disabled={unit !== undefined && quantity <= min}
        onClick={() => onChange(quantity - 1)}
        className={button}
      >
        &minus;
      </button>
      <span className="min-w-16 text-center text-sm tabular-nums">{unit ?? quantity}</span>
      <button
        type="button"
        aria-label={increaseLabel}
        onClick={() => onChange(quantity + 1)}
        className={button}
      >
        +
      </button>
    </div>
  );
}
