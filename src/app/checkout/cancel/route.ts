import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { abandonCardPayment } from "@/lib/payments/core";
import { getStripe, stripeGateway } from "@/lib/payments/stripe-gateway";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where Stripe sends a customer who goes back instead of paying. The order is
 * cancelled so it stops holding room in the Slot, and the customer returns to
 * checkout with their Cart still in the browser to try again.
 */
export async function GET(request: NextRequest) {
  const orderId = request.nextUrl.searchParams.get("order") ?? "";
  const stripe = getStripe();
  if (UUID.test(orderId) && stripe) {
    try {
      await abandonCardPayment(getDb(), stripeGateway(stripe), orderId);
    } catch (err) {
      // The Payment Hold lapses on its own, so a failure here costs nothing lasting.
      console.error(`[payments] Could not cancel abandoned order ${orderId}`, err);
    }
  }
  return NextResponse.redirect(new URL("/checkout?payment=cancelled", request.url), 303);
}
