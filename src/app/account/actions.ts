"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { getCurrentCafe } from "@/lib/cafe";
import { requireOrderer } from "@/lib/auth/session";
import { addOrderer, applyForAccount, updateOrderer } from "@/lib/accounts/core";
import {
  ApplicationForm,
  NewOrdererForm,
  OrdererForm,
  fields,
  firstError,
  readOptionalDollars,
} from "@/lib/accounts/forms";

export type ApplyState = { applied: boolean; error: string | null };

/** Anyone may apply. The Account starts pending until the cafe approves it. */
export async function applyAction(_prev: ApplyState, formData: FormData): Promise<ApplyState> {
  const parsed = ApplicationForm.safeParse(
    fields(formData, [
      "businessName",
      "abn",
      "contactName",
      "contactEmail",
      "contactPhone",
      "addressLine1",
      "suburb",
      "postcode",
    ]),
  );
  if (!parsed.success) return { applied: false, error: firstError(parsed.error) };

  const cafe = await getCurrentCafe();
  const result = await applyForAccount(getDb(), cafe.id, parsed.data);
  if (!result.ok) return { applied: false, error: result.error };
  return { applied: true, error: null };
}

export type PeopleState = { error: string | null; saved: boolean };

const ORDERER_TEXT = ["name", "spendLimit", "spendLimitPeriod"];
const ORDERER_BOXES = ["authorised", "isAccountAdmin"];

/**
 * An Account Admin authorises someone to order for the Account. The Account
 * comes from the signed-in Orderer's Session, never from the form.
 */
export async function addOrdererAction(
  _prev: PeopleState,
  formData: FormData,
): Promise<PeopleState> {
  const actor = await requireOrderer();
  const parsed = NewOrdererForm.safeParse(
    fields(formData, [...ORDERER_TEXT, "email"], ORDERER_BOXES),
  );
  if (!parsed.success) return { error: firstError(parsed.error), saved: false };
  const limit = readOptionalDollars(parsed.data.spendLimit);
  if (!limit.ok) return { error: "Enter a Spend Limit like 50 or 12.50, or leave it blank", saved: false };

  const result = await addOrderer(getDb(), actor, {
    ...parsed.data,
    spendLimitCents: limit.cents,
  });
  if (!result.ok) return { error: result.error, saved: false };
  revalidatePath("/account");
  return { error: null, saved: true };
}

export async function updateOrdererAction(
  _prev: PeopleState,
  formData: FormData,
): Promise<PeopleState> {
  const actor = await requireOrderer();
  const ordererId = String(formData.get("ordererId") ?? "");
  const parsed = OrdererForm.safeParse(fields(formData, ORDERER_TEXT, ORDERER_BOXES));
  if (!ordererId || !parsed.success) {
    return { error: parsed.success ? "Missing who to change" : firstError(parsed.error), saved: false };
  }
  const limit = readOptionalDollars(parsed.data.spendLimit);
  if (!limit.ok) return { error: "Enter a Spend Limit like 50 or 12.50, or leave it blank", saved: false };

  const result = await updateOrderer(getDb(), actor, ordererId, {
    ...parsed.data,
    spendLimitCents: limit.cents,
  });
  if (!result.ok) return { error: result.error, saved: false };
  revalidatePath("/account");
  return { error: null, saved: true };
}
