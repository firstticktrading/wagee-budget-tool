import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { cafes } from "@/db/schema";
import { CafeSettingsForm } from "@/components/cafe-settings-form";
import { orderReferencePrefix } from "@/domain/checkout";
import { centsToDollarInput } from "@/domain/money";
import { requireManager } from "@/lib/auth/session";
import { updateCafeSettings } from "./actions";

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading settings…</p>}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  // Live data: always rendered at request time.
  await connection();
  const staff = await requireManager();
  const [cafe] = await getDb().select().from(cafes).where(eq(cafes.id, staff.cafeId)).limit(1);
  if (!cafe) throw new Error("This staff member's cafe no longer exists.");

  return (
    <main className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Your cafe&rsquo;s details and delivery rules. Changes show in the shop and checkout as
          soon as you save.
        </p>
      </header>
      <CafeSettingsForm
        action={updateCafeSettings}
        values={{
          name: cafe.name,
          email: cafe.email ?? "",
          phone: cafe.phone ?? "",
          addressLine1: cafe.addressLine1 ?? "",
          suburb: cafe.suburb ?? "",
          state: cafe.state ?? "",
          postcode: cafe.postcode ?? "",
          abn: cafe.abn ?? "",
          timezone: cafe.timezone,
          deliveryEnabled: cafe.deliveryEnabled,
          deliveryFee: centsToDollarInput(cafe.deliveryFeeCents),
          deliveryFreeOver: centsToDollarInput(cafe.deliveryFreeOverCents),
          deliverySuburbs: cafe.deliverySuburbs.join("\n"),
          quoteValidDays: String(cafe.quoteValidDays),
          orderPrefix: cafe.branding.orderPrefix ?? "",
          invoicePaymentDetails: cafe.invoicePaymentDetails ?? "",
        }}
        defaultOrderPrefix={orderReferencePrefix({ slug: cafe.slug, branding: {} })}
      />
    </main>
  );
}
