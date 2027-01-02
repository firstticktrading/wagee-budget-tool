"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { cafes } from "@/db/schema";
import { type CafeSettingsInput, parseCafeSettings } from "@/domain/cafe-settings";
import { requireManager } from "@/lib/auth/session";

export type SettingsFormState = {
  error: string | null;
  saved: boolean;
  /** Counts submissions, so the form can redraw itself after each one. */
  attempt: number;
  /** What was typed, handed back on a refusal so nothing has to be retyped. */
  typed?: CafeSettingsInput;
};

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "");

/**
 * Saves the cafe's own settings. A server action is a public endpoint, so this
 * checks for a Manager itself, and writes only to the cafe that staff member
 * belongs to.
 */
export async function updateCafeSettings(
  prev: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  const staff = await requireManager();

  const typed: CafeSettingsInput = {
    name: text(formData, "name"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    addressLine1: text(formData, "addressLine1"),
    suburb: text(formData, "suburb"),
    state: text(formData, "state"),
    postcode: text(formData, "postcode"),
    abn: text(formData, "abn"),
    timezone: text(formData, "timezone"),
    deliveryEnabled: formData.get("deliveryEnabled") === "on",
    deliveryFee: text(formData, "deliveryFee"),
    deliveryFreeOver: text(formData, "deliveryFreeOver"),
    deliverySuburbs: text(formData, "deliverySuburbs"),
    quoteValidDays: text(formData, "quoteValidDays"),
    orderPrefix: text(formData, "orderPrefix"),
    invoicePaymentDetails: text(formData, "invoicePaymentDetails"),
  };
  const attempt = prev.attempt + 1;

  const result = parseCafeSettings(typed);
  if (!result.ok) return { error: result.error, saved: false, attempt, typed };

  const db = getDb();
  const { orderPrefix, ...columns } = result.settings;

  // The order prefix lives in branding next to other keys, which are kept.
  const [current] = await db
    .select({ branding: cafes.branding })
    .from(cafes)
    .where(eq(cafes.id, staff.cafeId))
    .limit(1);
  const branding = { ...(current?.branding ?? {}) };
  if (orderPrefix) branding.orderPrefix = orderPrefix;
  else delete branding.orderPrefix;

  await db.update(cafes).set({ ...columns, branding }).where(eq(cafes.id, staff.cafeId));

  // The shop, checkout and admin all read these values, so nothing may keep an
  // old copy.
  revalidatePath("/", "layout");
  return { error: null, saved: true, attempt };
}
