"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { ACCOUNT_STATUSES } from "@/domain/accounts";
import { requireManager } from "@/lib/auth/session";
import { moveAccount, setInvoicingTerms } from "@/lib/accounts/core";
import { InvoicingForm, fields, firstError, readOptionalDollars } from "@/lib/accounts/forms";

/**
 * Only the cafe approves Accounts and grants invoicing. Each action checks for
 * a Manager itself: a server action is a public endpoint, whatever the layout says.
 */

export type AdminState = { error: string | null; saved: boolean };

export async function moveAccountAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const staff = await requireManager();
  const accountId = String(formData.get("accountId") ?? "");
  const to = z.enum(ACCOUNT_STATUSES).safeParse(formData.get("to"));
  if (!accountId || !to.success) return { error: "Missing which Account or what to do", saved: false };

  const result = await moveAccount(getDb(), staff.cafeId, staff.staffUserId, accountId, to.data);
  if (!result.ok) return { error: result.error, saved: false };
  revalidatePath("/admin/accounts");
  revalidatePath(`/admin/accounts/${accountId}`);
  return { error: null, saved: true };
}

export async function saveInvoicingAction(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  const staff = await requireManager();
  const accountId = String(formData.get("accountId") ?? "");
  const parsed = InvoicingForm.safeParse(
    fields(formData, ["paymentTermsDays", "creditLimit"], ["invoicingEnabled", "purchaseOrderRequired"]),
  );
  if (!accountId || !parsed.success) {
    return { error: parsed.success ? "Missing which Account" : firstError(parsed.error), saved: false };
  }
  // A credit limit is a cap on the Account as a whole, typed like a Spend Limit.
  const credit = readOptionalDollars(parsed.data.creditLimit);
  if (!credit.ok) return { error: "Enter a credit limit like 2000, or leave it blank", saved: false };

  const result = await setInvoicingTerms(getDb(), staff.cafeId, accountId, {
    invoicingEnabled: parsed.data.invoicingEnabled,
    paymentTermsDays: parsed.data.paymentTermsDays,
    creditLimitCents: credit.cents,
    purchaseOrderRequired: parsed.data.purchaseOrderRequired,
  });
  if (!result.ok) return { error: result.error, saved: false };
  revalidatePath(`/admin/accounts/${accountId}`);
  return { error: null, saved: true };
}
