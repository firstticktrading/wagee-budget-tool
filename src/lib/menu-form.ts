import type { PackageFormValues } from "@/components/package-form";
import type { packageChoices, packages } from "@/db/schema";
import { formatChoiceLines } from "@/domain/choices";
import { centsToDollarInput } from "@/domain/money";

/** A saved Package as the menu editor's form shows it. */
export function packageFormValues(
  item: typeof packages.$inferSelect,
  choices: (typeof packageChoices.$inferSelect)[],
): PackageFormValues & { id: string } {
  return {
    id: item.id,
    name: item.name,
    description: item.description ?? "",
    category: item.category ?? "",
    allergens: item.allergens ?? "",
    mode: item.mode,
    price: centsToDollarInput(item.priceCents),
    serves: item.serves === null ? "" : String(item.serves),
    leadTimeDays: item.leadTimeDays,
    minQuantity: item.minQuantity,
    active: item.active,
    choiceGroup: choices[0]?.groupName ?? "",
    choiceLines: formatChoiceLines(choices),
  };
}
