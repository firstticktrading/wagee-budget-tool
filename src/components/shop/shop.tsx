"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useCart, writeCart } from "./cart-store";
import {
  type CartEntry,
  type MenuPackage,
  addToCart,
  entryKey,
  removeFromCart,
  resolveCart,
  setQuantity,
} from "@/domain/cart";
import { earliestServiceDate, leadTimeDrivers } from "@/domain/lead-time";
import { formatServiceDate, priceLabel, quantityLabel, servesLabel } from "@/domain/menu-copy";
import { formatCents } from "@/domain/money";
import { type DeliveryRules, priceOrder } from "@/domain/pricing";

export type ShopCafe = {
  name: string;
  timezone: string;
  gstBasisPoints: number;
  rules: DeliveryRules;
};

const subscribeNever = () => () => {};

export function Shop({ cafe, menu }: { cafe: ShopCafe; menu: MenuPackage[] }) {
  const cart = useCart();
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
  const categories = [...byCategory.keys()];
  const shortestNotice = menu.length > 0 ? Math.min(...menu.map((p) => p.leadTimeDays)) : 0;
  const inCart = new Map<string, number>();
  for (const line of lines) inCart.set(line.packageId, (inCart.get(line.packageId) ?? 0) + line.quantity);

  return (
    <>
      <div className="pb-28">
        {categories.length > 1 ? <CategoryBar categories={categories} /> : null}
        <div className="space-y-10 pt-6">
          {[...byCategory.entries()].map(([category, items], i) => (
            <section key={category} id={categoryId(i)} className="scroll-mt-20 space-y-3 sm:scroll-mt-32">
              <h2 className="section-title">{category}</h2>
              <ul className="card divide-y divide-neutral-200">
                {items.map((pkg) => (
                  <PackageRow
                    key={pkg.id}
                    pkg={pkg}
                    inCart={inCart.get(pkg.id) ?? 0}
                    needsExtraNotice={pkg.leadTimeDays > shortestNotice}
                    onAdd={(entry) => writeCart(addToCart(cart, entry, menu))}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>

      {open && itemCount > 0 ? (
        <div aria-hidden className="fixed inset-0 z-10 bg-neutral-900/40" onClick={() => setOpen(false)} />
      ) : null}

      {itemCount > 0 || dropped.length > 0 ? (
        <div
          className={`fixed inset-x-0 bottom-0 z-20 pb-[env(safe-area-inset-bottom)] ${
            open ? "rounded-t-2xl bg-white shadow-xl sm:mx-auto sm:max-w-2xl" : ""
          }`}
        >
          <div className="mx-auto w-full max-w-2xl px-4 py-3">
            {open ? (
              <div className="max-h-[75vh] space-y-4 overflow-y-auto pb-1">
                <div className="flex items-center justify-between">
                  <h2 className="section-title">Your cart</h2>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-expanded
                    className="link min-h-11 px-2 text-sm"
                  >
                    Close
                  </button>
                </div>

                {dropped.length > 0 ? (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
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
                    <li key={line.key} className="space-y-3 py-4 first:pt-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium">{line.name}</p>
                          {line.choiceName ? (
                            <p className="text-sm text-neutral-600">{line.choiceName}</p>
                          ) : null}
                        </div>
                        <p className="shrink-0 font-medium tabular-nums">
                          {formatCents(line.unitPriceCents * line.quantity)}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <Stepper
                          label={quantityLabel(line.mode, line.quantity)}
                          onChange={(by) => writeCart(setQuantity(cart, line.key, line.quantity + by, menu))}
                          decreaseLabel={
                            line.quantity - 1 < line.minQuantity
                              ? `Remove ${line.name}`
                              : `One fewer ${line.name}`
                          }
                          increaseLabel={`One more ${line.name}`}
                        />
                        <button
                          type="button"
                          onClick={() => writeCart(removeFromCart(cart, line.key))}
                          className="min-h-11 shrink-0 px-2 text-sm text-neutral-600 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                      {line.minQuantity > 1 && line.quantity === line.minQuantity ? (
                        <p className="text-sm text-neutral-500">
                          {quantityLabel(line.mode, line.minQuantity)} is the minimum.
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>

                {earliest ? (
                  <div className="rounded-xl bg-brand-soft px-4 py-3 text-sm">
                    <p>
                      Earliest we can serve this order: <strong>{formatServiceDate(earliest)}</strong>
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

                <div className="space-y-1">
                  <p className="flex justify-between text-lg font-semibold">
                    <span>Total</span>
                    <span className="tabular-nums">{formatCents(priced.totalCents)}</span>
                  </p>
                  <p className="text-sm text-neutral-600">
                    Includes {formatCents(priced.gstCents)} GST.
                    {priced.totalServes > 0 ? ` Feeds about ${priced.totalServes}.` : ""}
                    {deliveryNote(cafe.rules) ? ` ${deliveryNote(cafe.rules)}` : ""}
                  </p>
                </div>
                {lines.length > 0 ? (
                  <Link href="/checkout" className="btn-primary min-h-12 w-full text-base">
                    Go to checkout
                  </Link>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setOpen(true)}
                aria-expanded={false}
                className="btn-primary min-h-14 w-full justify-between gap-3 text-base shadow-lg"
              >
                <span>
                  View cart &middot; {itemCount} {itemCount === 1 ? "item" : "items"}
                </span>
                <span className="tabular-nums">{formatCents(priced.totalCents)}</span>
              </button>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

const categoryId = (index: number) => `menu-${index + 1}`;

/** What delivery costs, said before checkout so the fee is never a surprise. */
function deliveryNote(rules: DeliveryRules): string | null {
  if (!rules.deliveryEnabled) return null;
  if (rules.deliveryFeeCents === 0) return "Delivery is free.";
  return `Delivery is ${formatCents(rules.deliveryFeeCents)}, or free over ${formatCents(rules.deliveryFreeOverCents)}.`;
}

/** Jumps to a part of the menu. Stays at the top of the screen and marks where you are. */
function CategoryBar({ categories }: { categories: string[] }) {
  const [current, setCurrent] = useState(0);
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    const sections = categories.map((_, i) => document.getElementById(categoryId(i)));
    const update = () => {
      // The last section whose heading has passed under the bar. At the very
      // bottom it is the last one, which may be too short to reach the top.
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const passed = sections.filter((s) => s && s.getBoundingClientRect().top < 140).length;
      setCurrent(atEnd && window.scrollY > 0 ? sections.length - 1 : Math.max(0, passed - 1));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [categories.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Moves only the bar sideways; scrollIntoView could also move the page.
    const link = bar.current?.children[current] as HTMLElement | undefined;
    if (link) bar.current?.scrollTo({ left: link.offsetLeft - 16, behavior: "smooth" });
  }, [current]);

  return (
    <nav
      ref={bar}
      aria-label="Menu sections"
      className="no-scrollbar sticky top-0 z-[5] -mx-4 flex gap-2 overflow-x-auto border-b border-neutral-200 bg-page px-4 py-2 sm:flex-wrap sm:gap-1"
    >
      {categories.map((category, i) => (
        <a
          key={category}
          href={`#${categoryId(i)}`}
          aria-current={i === current ? "true" : undefined}
          className={`flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-medium ${
            i === current ? "bg-brand text-white" : "text-neutral-700 hover:bg-neutral-200"
          }`}
        >
          {category}
        </a>
      ))}
    </nav>
  );
}

/** One thing on the menu. The choice and quantity stay tucked away until "Add" is pressed. */
function PackageRow({
  pkg,
  inCart,
  needsExtraNotice,
  onAdd,
}: {
  pkg: MenuPackage;
  inCart: number;
  /** True when this needs more notice than most of the menu, so it is worth saying. */
  needsExtraNotice: boolean;
  onAdd: (entry: CartEntry) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [choiceId, setChoiceId] = useState("");
  const [quantity, setQuantityState] = useState(pkg.minQuantity);

  const needsChoice = pkg.choices.length > 0;
  const serves = servesLabel(pkg);
  const groupName = pkg.choices[0]?.groupName ?? "Choice";
  const choice = pkg.choices.find((c) => c.id === choiceId);
  const facts = [
    serves,
    pkg.minQuantity > 1 ? `min ${pkg.minQuantity}` : null,
    needsExtraNotice ? `${pkg.leadTimeDays}\u00a0days’\u00a0notice` : null,
  ].filter(Boolean);

  return (
    <li className="p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold">{pkg.name}</h3>
          {pkg.description ? <p className="text-sm text-neutral-600">{pkg.description}</p> : null}
          <p className="text-sm">
            <span className="font-medium">{priceLabel(pkg)}</span>
            {facts.length > 0 ? <span className="text-neutral-600"> &middot; {facts.join(" · ")}</span> : null}
          </p>
          {pkg.allergens ? <p className="text-sm text-neutral-600">Allergens: {pkg.allergens}</p> : null}
          {inCart > 0 ? (
            <p role="status" className="text-sm font-medium text-brand">
              ✓ {quantityLabel(pkg.mode, inCart)} in your cart
            </p>
          ) : null}
        </div>
        <button
          type="button"
          aria-expanded={choosing}
          aria-label={choosing ? `Close ${pkg.name}` : `Add ${pkg.name}`}
          onClick={() => setChoosing((c) => !c)}
          className={`btn-secondary shrink-0 ${choosing ? "text-neutral-600" : "border-brand text-brand"}`}
        >
          {choosing ? "Close" : "Add"}
        </button>
      </div>

      {choosing ? (
        <div className="mt-4 space-y-3">
          {needsChoice ? (
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{groupName}</span>
              <select value={choiceId} onChange={(e) => setChoiceId(e.target.value)} className="field">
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
              label={quantityLabel(pkg.mode, quantity)}
              atMinimum={quantity <= pkg.minQuantity}
              onChange={(by) => setQuantityState(Math.max(pkg.minQuantity, quantity + by))}
              decreaseLabel={`One fewer ${pkg.name}`}
              increaseLabel={`One more ${pkg.name}`}
            />
            <button
              type="button"
              disabled={needsChoice && !choice}
              onClick={() => {
                onAdd({ packageId: pkg.id, choiceId: needsChoice ? choiceId : null, quantity });
                setQuantityState(pkg.minQuantity);
                setChoiceId("");
                setChoosing(false);
              }}
              className="btn-primary grow sm:grow-0"
            >
              {needsChoice && !choice
                ? "Pick an option above"
                : `Add to cart · ${formatCents((pkg.priceCents + (choice?.priceDeltaCents ?? 0)) * quantity)}`}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function Stepper({
  label,
  atMinimum = false,
  onChange,
  decreaseLabel,
  increaseLabel,
}: {
  label: string;
  /** Stops at the minimum on the menu. In the cart, going below it removes the line (see setQuantity). */
  atMinimum?: boolean;
  onChange: (by: 1 | -1) => void;
  decreaseLabel: string;
  increaseLabel: string;
}) {
  const button = "flex size-11 items-center justify-center rounded-full text-xl text-brand disabled:text-neutral-400";
  return (
    <div className="inline-flex items-center rounded-full border border-neutral-300 bg-white">
      <button
        type="button"
        aria-label={decreaseLabel}
        disabled={atMinimum}
        onClick={() => onChange(-1)}
        className={button}
      >
        &minus;
      </button>
      <span className="min-w-18 text-center text-sm font-medium tabular-nums">{label}</span>
      <button type="button" aria-label={increaseLabel} onClick={() => onChange(1)} className={button}>
        +
      </button>
    </div>
  );
}
