"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { packages } from "@/db/schema";
import { parseDollarsToCents } from "@/domain/money";
import { parseChoiceLines } from "@/domain/choices";
import { PRICING_MODES } from "@/domain/pricing";
import { requireManager } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";
import {
  addPackage,
  moveCategory,
  movePackage,
  type PackageDetails,
  recordServes,
  savePackage,
} from "@/lib/menu-editor";

const optionalInt = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= max), {
      message: "Must be a whole number",
    });

const PackageForm = z.object({
  name: z.string().trim().min(1, "Give it a name"),
  description: z.string().trim().transform((v) => v || null),
  category: z.string().trim().min(1, "Give it a category"),
  allergens: z.string().trim().transform((v) => v || null),
  mode: z.enum(PRICING_MODES),
  price: z
    .string()
    .transform((v) => parseDollarsToCents(v))
    .refine((v): v is number => v !== null, { message: "Enter a price like 9.50" }),
  serves: optionalInt(1_000),
  leadTimeDays: z.coerce.number().int().min(1).max(30),
  minQuantity: z.coerce.number().int().min(1).max(1_000),
  active: z.string().nullable().transform((v) => v === "on"),
  choiceGroup: z.string().trim(),
  choiceLines: z.string(),
});

export type FormState = { error: string | null };

function read(formData: FormData) {
  return PackageForm.safeParse({
    name: formData.get("name") ?? "",
    description: formData.get("description") ?? "",
    category: formData.get("category") ?? "",
    mode: formData.get("mode") ?? "",
    price: formData.get("price") ?? "",
    serves: formData.get("serves") ?? "",
    leadTimeDays: formData.get("leadTimeDays") ?? "1",
    minQuantity: formData.get("minQuantity") ?? "1",
    allergens: formData.get("allergens") ?? "",
    active: formData.get("active"),
    choiceGroup: formData.get("choiceGroup") ?? "",
    choiceLines: formData.get("choiceLines") ?? "",
  });
}

function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Something in that form was not valid";
}

function details({ price, choiceLines, ...v }: z.output<typeof PackageForm>): PackageDetails {
  return { ...v, priceCents: price, choices: parseChoiceLines(choiceLines) };
}

// The customer's menu and checkout read the same Packages.
function refresh() {
  revalidatePath("/admin/menu");
  revalidatePath("/");
  revalidatePath("/checkout");
}

export async function createPackage(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireManager();
  const parsed = read(formData);
  if (!parsed.success) return { error: firstError(parsed.error) };

  const cafe = await getCurrentCafe();
  await addPackage(getDb(), cafe.id, details(parsed.data));

  refresh();
  redirect("/admin/menu");
}

export async function updatePackage(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireManager();
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Missing which item to save" };

  const parsed = read(formData);
  if (!parsed.success) return { error: firstError(parsed.error) };

  const cafe = await getCurrentCafe();
  const saved = await savePackage(getDb(), cafe.id, id, details(parsed.data));
  if (!saved) return { error: "That item is no longer on your menu" };

  refresh();
  redirect("/admin/menu");
}

const direction = (formData: FormData) => (formData.get("direction") === "up" ? "up" : "down");

export async function movePackageAction(formData: FormData) {
  await requireManager();
  const cafe = await getCurrentCafe();
  await movePackage(getDb(), cafe.id, String(formData.get("id") ?? ""), direction(formData));
  refresh();
}

export async function moveCategoryAction(formData: FormData) {
  await requireManager();
  const cafe = await getCurrentCafe();
  const category = String(formData.get("category") ?? "") || null;
  await moveCategory(getDb(), cafe.id, category, direction(formData));
  refresh();
}

/** Saves the numbers that were filled in and leaves the blanks for another day. */
export async function saveServes(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireManager();
  const serves = new Map<string, number>();
  for (const [key, value] of formData) {
    if (!key.startsWith("serves:") || String(value).trim() === "") continue;
    const count = Number(value);
    if (!Number.isInteger(count) || count < 1 || count > 1_000) {
      return { error: "Use whole numbers from 1 to 1000, like 10" };
    }
    serves.set(key.slice("serves:".length), count);
  }

  const cafe = await getCurrentCafe();
  await recordServes(getDb(), cafe.id, serves);
  refresh();
  return { error: null };
}

/** Items are retired rather than deleted, so past orders keep their meaning. */
export async function setPackageActive(formData: FormData) {
  await requireManager();
  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "true";
  if (!id) return;

  const cafe = await getCurrentCafe();
  await getDb()
    .update(packages)
    .set({ active })
    .where(and(eq(packages.id, id), eq(packages.cafeId, cafe.id)));

  refresh();
}
