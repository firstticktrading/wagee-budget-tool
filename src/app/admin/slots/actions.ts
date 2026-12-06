"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { addDays, localDateString } from "@/domain/lead-time";
import { formatServiceDate } from "@/domain/menu-copy";
import {
  MAX_GENERATE_DAYS,
  parseSlotOverride,
  parseSlotTemplate,
  parseWholeNumber,
} from "@/domain/slot-templates";
import { requireStaff } from "@/lib/auth/session";
import { cafeTimezone } from "@/lib/orders/core";
import { deleteTemplate, generateSlots, saveTemplate, updateSlot } from "@/lib/slots/core";

/**
 * Server actions for /admin/slots. Each is a public endpoint, so each checks
 * for staff itself and works only on that staff member's cafe.
 */

export type SlotsFormState = {
  error: string | null;
  message: string | null;
  /** Counts submissions, so a form can redraw itself after each one. */
  attempt: number;
};

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "");

// The checkout reads Slots too, so its copy must not go stale either.
function refresh() {
  revalidatePath("/admin/slots");
  revalidatePath("/checkout");
}

export async function saveSlotTemplate(prev: SlotsFormState, formData: FormData): Promise<SlotsFormState> {
  const staff = await requireStaff();
  const attempt = prev.attempt + 1;
  const parsed = parseSlotTemplate({
    weekday: text(formData, "weekday"),
    startTime: text(formData, "startTime"),
    endTime: text(formData, "endTime"),
    capacityServes: text(formData, "capacityServes"),
    maxOrders: text(formData, "maxOrders"),
    cutoffHoursBefore: text(formData, "cutoffHoursBefore"),
    active: formData.get("active") === "on",
  });
  if (!parsed.ok) return { error: parsed.error, message: null, attempt };

  const templateId = text(formData, "templateId") || null;
  const result = await saveTemplate(getDb(), staff.cafeId, templateId, parsed.value);
  if (!result.ok) return { error: result.error, message: null, attempt };

  refresh();
  return {
    error: null,
    message: templateId
      ? "Saved. Slots you generate from now on use this; slots that already exist are unchanged."
      : "Added. Generate slots to put it on sale.",
    attempt,
  };
}

export async function deleteSlotTemplate(formData: FormData): Promise<void> {
  const staff = await requireStaff();
  await deleteTemplate(getDb(), staff.cafeId, text(formData, "templateId"));
  refresh();
}

export async function generateSlotsAction(prev: SlotsFormState, formData: FormData): Promise<SlotsFormState> {
  const staff = await requireStaff();
  const attempt = prev.attempt + 1;
  const days = parseWholeNumber(text(formData, "days"));
  if (days === null || days < 1 || days > MAX_GENERATE_DAYS) {
    return { error: `Choose between 1 and ${MAX_GENERATE_DAYS} days.`, message: null, attempt };
  }

  const db = getDb();
  const timeZone = await cafeTimezone(db, staff.cafeId);
  const fromDate = localDateString(new Date(), timeZone);
  const { created, existing } = await generateSlots(db, staff.cafeId, { fromDate, days, timeZone });

  refresh();
  const made = created === 1 ? "1 new slot" : `${created} new slots`;
  const kept = existing ? ` ${existing} already existed and were left as they are.` : "";
  return {
    error: null,
    message: `Made ${made} from today to ${formatServiceDate(addDays(fromDate, days - 1))}.${kept}`,
    attempt,
  };
}

export async function updateSlotAction(prev: SlotsFormState, formData: FormData): Promise<SlotsFormState> {
  const staff = await requireStaff();
  const attempt = prev.attempt + 1;
  const parsed = parseSlotOverride({
    capacityServes: text(formData, "capacityServes"),
    maxOrders: text(formData, "maxOrders"),
    closed: formData.get("closed") === "on",
    note: text(formData, "note"),
  });
  if (!parsed.ok) return { error: parsed.error, message: null, attempt };

  const result = await updateSlot(getDb(), staff.cafeId, text(formData, "slotId"), parsed.value);
  if (!result.ok) return { error: result.error, message: null, attempt };

  refresh();
  return { error: null, message: parsed.value.closed ? "Closed. Checkout no longer offers it." : "Saved.", attempt };
}
