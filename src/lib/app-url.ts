import { headers } from "next/headers";

/**
 * The site's own address, for links in emails and for Stripe to send the
 * customer back to. NEXT_PUBLIC_APP_URL wins when set; otherwise it is read
 * from the request, so a fresh Vercel deploy works before anyone sets it.
 */
export async function appBaseUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
