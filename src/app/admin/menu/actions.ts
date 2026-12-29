"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { packageChoices, packages } from "@/db/schema";
import { parseDollarsToCents } from "@/domain/money";
import { parseChoiceLines } from "@/domain/choices";
import { PRICING_MODES } from "@/domain/pricing";
import { requireManager } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";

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
  mode: z.enum(PRICING_MODES),
  price: z
    .string()
    .transform((v) => parseDollarsToCents(v))
    .refine((v): v is number => v !== null, { message: "Enter a price like 9.50" }),
  serves: optionalInt(1_000),
  leadTimeDays: z.coerce.number().int().min(1).max(30),
  minQuantity: z.coerce.number().int().min(1).max(1_000),
  sortOrder: z.coerce.number().int().min(0).max(10_000),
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
    sortOrder: formData.get("sortOrder") ?? "0",
    active: formData.get("active"),
    choiceGroup: formData.get("choiceGroup") ?? "",
    choiceLines: formData.get("choiceLines") ?? "",
  });
}

function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Something in that form was not valid";
}

/**
 * Options are replaced wholesale on save. That is safe because order and quote
 * lines snapshot the chosen choice's name, so removing one here cannot rewrite
 * what somebody already ordered.
 */
async function writeOptions(
  cafeId: string,
  packageId: string,
  groupName: string,
  choicesText: string,
) {
  const db = getDb();
  await db.delete(packageChoices).where(eq(packageChoices.packageId, packageId));

  const choices = parseChoiceLines(choicesText);

  if (!groupName || choices.length === 0) return;

  await db.insert(packageChoices).values(
    choices.map((choice, index) => ({
      cafeId,
      packageId,
      groupName,
      name: choice.name,
      priceDeltaCents: choice.priceDeltaCents,
      sortOrder: index,
    })),
  );
}

export async function createPackage(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireManager();
  const parsed = read(formData);
  if (!parsed.success) return { error: firstError(parsed.error) };

  const cafe = await getCurrentCafe();
  const db = getDb();
  const v = parsed.data;

  const [created] = await db
    .insert(packages)
    .values({
      cafeId: cafe.id,
      name: v.name,
      description: v.description,
      category: v.category,
      mode: v.mode,
      priceCents: v.price,
      serves: v.mode === "per_head" ? 1 : v.serves,
      leadTimeDays: v.leadTimeDays,
      minQuantity: v.minQuantity,
      sortOrder: v.sortOrder,
      active: v.active,
    })
    .returning();

  await writeOptions(cafe.id, created.id, v.choiceGroup, v.choiceLines);

  revalidatePath("/admin/menu");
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
  const db = getDb();
  const v = parsed.data;

  await db
    .update(packages)
    .set({
      name: v.name,
      description: v.description,
      category: v.category,
      mode: v.mode,
      priceCents: v.price,
      serves: v.mode === "per_head" ? 1 : v.serves,
      leadTimeDays: v.leadTimeDays,
      minQuantity: v.minQuantity,
      sortOrder: v.sortOrder,
      active: v.active,
    })
    .where(and(eq(packages.id, id), eq(packages.cafeId, cafe.id)));

  await writeOptions(cafe.id, id, v.choiceGroup, v.choiceLines);

  revalidatePath("/admin/menu");
  redirect("/admin/menu");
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

  revalidatePath("/admin/menu");
}
