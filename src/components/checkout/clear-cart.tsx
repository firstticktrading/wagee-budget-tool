"use client";

import { useEffect } from "react";
import { clearCart } from "../shop/cart-store";

/** Empties the Cart once its order is confirmed. Renders nothing. */
export function ClearCart() {
  useEffect(() => {
    clearCart();
  }, []);
  return null;
}
