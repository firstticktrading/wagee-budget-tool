"use client";

import { useSyncExternalStore } from "react";
import { type CartEntry, parseStoredCart } from "@/domain/cart";

const STORAGE_KEY = "cart:v1";

// The Cart lives in localStorage and is read through useSyncExternalStore, so
// the server render (an empty Cart) and the first client render agree, and the
// real Cart appears straight after hydration. Shared by the shop and checkout.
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

export function writeCart(next: CartEntry[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

export function clearCart() {
  window.localStorage.removeItem(STORAGE_KEY);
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

export function useCart(): CartEntry[] {
  return useSyncExternalStore(subscribe, readCart, () => EMPTY_CART);
}

/** True once the browser has taken over, so pages can tell "empty" from "not read yet". */
const subscribeNever = () => () => {};
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribeNever, () => true, () => false);
}
