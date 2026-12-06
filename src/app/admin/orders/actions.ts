"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { CATERING_ORDER_STATUSES } from "@/domain/orders";
import { requireStaff } from "@/lib/auth/session";
import { cancelOrder, moveOrder } from "@/lib/orders/core";

/**
 * Staff actions on a Catering Order. Each checks for staff itself: a server
 * action is a public endpoint, whatever the layout says.
 *
 * Refunds are not here yet. When card payments (T6) land, add a refund action
 * that calls refundOrder() from src/lib/orders/core.ts with a Stripe
 * CardRefunder; the recording, locking and limits are already done there.
 */

export type OrderActionState = { error: string | null; saved: boolean };

function done(orderId: string): OrderActionState {
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  return { error: null, saved: true };
}

export async function moveOrderAction(
  _prev: OrderActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const staff = await requireStaff();
  const orderId = z.uuid().safeParse(formData.get("orderId"));
  const to = z.enum(CATERING_ORDER_STATUSES).safeParse(formData.get("to"));
  if (!orderId.success || !to.success) return { error: "Missing which order or where to move it", saved: false };

  const result = await moveOrder(getDb(), staff, orderId.data, to.data);
  if (!result.ok) return { error: result.error, saved: false };
  return done(orderId.data);
}

export async function cancelOrderAction(
  _prev: OrderActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const staff = await requireStaff();
  const orderId = z.uuid().safeParse(formData.get("orderId"));
  if (!orderId.success) return { error: "Missing which order", saved: false };

  const result = await cancelOrder(getDb(), staff, orderId.data, String(formData.get("reason") ?? ""));
  if (!result.ok) return { error: result.error, saved: false };
  return done(orderId.data);
}
