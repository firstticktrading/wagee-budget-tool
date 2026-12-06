import { z } from "zod";
import { SPEND_LIMIT_PERIODS } from "@/domain/accounts";
import { parseDollarsToCents } from "@/domain/money";

/**
 * Form parsing shared by the Account and admin server actions. Kept out of the
 * "use server" files, which may only export async functions.
 */

export const optionalText = z
  .string()
  .trim()
  .transform((v) => v || null);

export const ApplicationForm = z.object({
  businessName: z.string().trim().min(1, "Enter the business's name"),
  abn: optionalText,
  contactName: z.string().trim().min(1, "Enter your name"),
  contactEmail: z.string().trim().email("Enter your email address"),
  contactPhone: optionalText,
  addressLine1: optionalText,
  suburb: optionalText,
  postcode: optionalText,
});

const SpendLimitFields = {
  spendLimit: z.string().trim(),
  spendLimitPeriod: z.enum(SPEND_LIMIT_PERIODS),
};

export const OrdererForm = z.object({
  name: z.string().trim().min(1, "Enter their name"),
  authorised: z
    .string()
    .nullable()
    .transform((v) => v === "on"),
  isAccountAdmin: z
    .string()
    .nullable()
    .transform((v) => v === "on"),
  ...SpendLimitFields,
});

export const NewOrdererForm = OrdererForm.extend({
  email: z.string().trim().email("Enter their email address"),
});

/** For a Spend Limit or credit limit: blank means none; anything else must be a real amount. */
export function readOptionalDollars(raw: string): { ok: true; cents: number | null } | { ok: false } {
  if (raw === "") return { ok: true, cents: null };
  const cents = parseDollarsToCents(raw);
  if (cents === null || cents <= 0) return { ok: false };
  return { ok: true, cents };
}

export const InvoicingForm = z.object({
  invoicingEnabled: z
    .string()
    .nullable()
    .transform((v) => v === "on"),
  paymentTermsDays: z.coerce.number().int().min(0).max(90),
  creditLimit: z.string().trim(),
  purchaseOrderRequired: z
    .string()
    .nullable()
    .transform((v) => v === "on"),
});

export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Something in that form was not valid";
}

/** Text fields read as "" when absent; ticked checkboxes read as "on", unticked as null. */
export function fields(formData: FormData, text: string[], checkboxes: string[] = []) {
  return {
    ...Object.fromEntries(text.map((n) => [n, String(formData.get(n) ?? "")])),
    ...Object.fromEntries(
      checkboxes.map((n) => [n, formData.get(n) === null ? null : String(formData.get(n))]),
    ),
  };
}
