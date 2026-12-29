"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { parseDollarsToCents } from "@/domain/money";
import { CATERING_ORDER_STATUSES } from "@/domain/orders";
import { requireManager, requireStaff } from "@/lib/auth/session";
import { cancelOrder, moveOrder, refundOrder } from "@/lib/orders/core";
import { getStripe, stripeRefunder } from "@/lib/payments/stripe-gateway";

/**
 * Staff actions on a Catering Order. Anyone on staff may move one along;
 * only a Manager may cancel or refund. Each checks for itself: a server action
 * is a public endpoint, whatever the page shows.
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
  const staff = await requireManager();
  const orderId = z.uuid().safeParse(formData.get("orderId"));
  if (!orderId.success) return { error: "Missing which order", saved: false };

  const result = await cancelOrder(getDb(), staff, orderId.data, String(formData.get("reason") ?? ""));
  if (!result.ok) return { error: result.error, saved: false };
  return done(orderId.data);
}

export async function refundOrderAction(
  _prev: OrderActionState,
  formData: FormData,
): Promise<OrderActionState> {
  const staff = await requireManager();
  const orderId = z.uuid().safeParse(formData.get("orderId"));
  const requestId = z.uuid().safeParse(formData.get("requestId"));
  if (!orderId.success || !requestId.success) return { error: "Missing which order", saved: false };

  const cents = parseDollarsToCents(String(formData.get("amount") ?? ""));
  if (cents === null || cents <= 0) return { error: "Enter an amount like 45 or 45.50", saved: false };

  const stripe = getStripe();
  if (!stripe) return { error: "Card payments aren't set up, so refunds can't be made here.", saved: false };

  const result = await refundOrder(getDb(), staff, orderId.data, cents, stripeRefunder(stripe), requestId.data);
  if (!result.ok) return { error: result.error, saved: false };
  return done(orderId.data);
}
