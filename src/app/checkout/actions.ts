"use server";

import { getDb } from "@/db";
import { CheckoutInput } from "@/domain/checkout";
import { getCurrentCafe } from "@/lib/cafe";
import { type PlaceOrderResult, placeCateringOrder } from "@/lib/place-order";

/**
 * Places the order and hands back where to go next. It does not redirect
 * itself: the browser has to clear the Cart first, and only it can.
 */
export async function placeOrder(raw: unknown): Promise<PlaceOrderResult> {
  const parsed = CheckoutInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Something in the form is not right." };
  }
  const cafe = await getCurrentCafe();
  return placeCateringOrder(getDb(), cafe.id, parsed.data);
}
