"use client";

import { useActionState } from "react";
import type { SettingsFormState } from "@/app/admin/settings/actions";
import {
  AUSTRALIAN_STATES,
  AUSTRALIAN_TIMEZONES,
  type CafeSettingsInput,
} from "@/domain/cafe-settings";

const field = "w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";
const label = "block text-sm font-medium text-neutral-800";
const hint = "mt-1 text-xs text-neutral-500";
const section = "space-y-4 rounded-xl border border-neutral-200 p-4 sm:p-5";

const TIMEZONE_LABELS: Record<string, string> = {
  "Australia/Melbourne": "Melbourne (VIC)",
  "Australia/Sydney": "Sydney (NSW, ACT)",
  "Australia/Brisbane": "Brisbane (QLD)",
  "Australia/Adelaide": "Adelaide (SA)",
  "Australia/Perth": "Perth (WA)",
  "Australia/Hobart": "Hobart (TAS)",
  "Australia/Darwin": "Darwin (NT)",
  "Australia/Lord_Howe": "Lord Howe Island",
  "Australia/Broken_Hill": "Broken Hill (NSW)",
  "Australia/Eucla": "Eucla (WA)",
};

export function CafeSettingsForm({
  action,
  values,
  defaultOrderPrefix,
}: {
  action: (prev: SettingsFormState, data: FormData) => Promise<SettingsFormState>;
  values: CafeSettingsInput;
  /** What order numbers start with when no prefix is set. */
  defaultOrderPrefix: string;
}) {
  const [state, formAction, pending] = useActionState(action, {
    error: null,
    saved: false,
    attempt: 0,
  });

  // After a refusal, show what was typed; after a save, the fresh values from
  // the server. Keying on the attempt redraws the fields either way.
  const v = state.typed ?? values;
  const zones = (AUSTRALIAN_TIMEZONES as readonly string[]).includes(v.timezone)
    ? AUSTRALIAN_TIMEZONES
    : [v.timezone, ...AUSTRALIAN_TIMEZONES];

  return (
    <form key={state.attempt} action={formAction} className="space-y-6">
      {state.error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p
          role="status"
          className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          Saved. The shop and checkout are using the new settings.
        </p>
      ) : null}

      <fieldset className={section}>
        <legend className="px-1 text-base font-semibold">Cafe details</legend>
        <div>
          <label className={label} htmlFor="name">
            Cafe name
          </label>
          <input id="name" name="name" defaultValue={v.name} className={field} required />
          <p className={hint}>Shown at the top of the shop and on order pages.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="email">
              Contact email
            </label>
            <input id="email" name="email" type="email" defaultValue={v.email} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="phone">
              Phone
            </label>
            <input id="phone" name="phone" type="tel" defaultValue={v.phone} className={field} />
          </div>
        </div>
        <div>
          <label className={label} htmlFor="addressLine1">
            Street address
          </label>
          <input
            id="addressLine1"
            name="addressLine1"
            defaultValue={v.addressLine1}
            className={field}
          />
          <p className={hint}>Where customers collect pickup orders.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={label} htmlFor="suburb">
              Suburb
            </label>
            <input id="suburb" name="suburb" defaultValue={v.suburb} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="state">
              State
            </label>
            <select id="state" name="state" defaultValue={v.state} className={field}>
              <option value="">—</option>
              {AUSTRALIAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="postcode">
              Postcode
            </label>
            <input
              id="postcode"
              name="postcode"
              inputMode="numeric"
              defaultValue={v.postcode}
              className={field}
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="abn">
              ABN
            </label>
            <input
              id="abn"
              name="abn"
              inputMode="numeric"
              defaultValue={v.abn}
              className={field}
            />
            <p className={hint}>Printed on invoices.</p>
          </div>
          <div>
            <label className={label} htmlFor="timezone">
              Timezone
            </label>
            <select id="timezone" name="timezone" defaultValue={v.timezone} className={field}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {TIMEZONE_LABELS[z] ?? z}
                </option>
              ))}
            </select>
            <p className={hint}>Lead times and Cutoffs are counted in this time.</p>
          </div>
        </div>
      </fieldset>

      <fieldset className={section}>
        <legend className="px-1 text-base font-semibold">Delivery</legend>
        <label className="flex items-center gap-3 text-sm font-medium text-neutral-800">
          <input
            type="checkbox"
            name="deliveryEnabled"
            defaultChecked={v.deliveryEnabled}
            className="size-5"
          />
          Offer delivery
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="deliveryFee">
              Delivery fee ($)
            </label>
            <input
              id="deliveryFee"
              name="deliveryFee"
              inputMode="decimal"
              defaultValue={v.deliveryFee}
              className={field}
            />
            <p className={hint}>Enter 0 to always deliver free.</p>
          </div>
          <div>
            <label className={label} htmlFor="deliveryFreeOver">
              Free delivery on orders over ($)
            </label>
            <input
              id="deliveryFreeOver"
              name="deliveryFreeOver"
              inputMode="decimal"
              defaultValue={v.deliveryFreeOver}
              className={field}
            />
            <p className={hint}>Counted after any discount.</p>
          </div>
        </div>
        <div>
          <label className={label} htmlFor="deliverySuburbs">
            Trade Area suburbs
          </label>
          <textarea
            id="deliverySuburbs"
            name="deliverySuburbs"
            defaultValue={v.deliverySuburbs}
            rows={6}
            className={field}
          />
          <p className={hint}>
            One suburb per line. Checkout only offers delivery to these suburbs.
          </p>
        </div>
      </fieldset>

      <fieldset className={section}>
        <legend className="px-1 text-base font-semibold">Orders and Quotes</legend>
        <div className="max-w-xs">
          <label className={label} htmlFor="orderPrefix">
            Order number prefix
          </label>
          <input
            id="orderPrefix"
            name="orderPrefix"
            defaultValue={v.orderPrefix}
            placeholder={defaultOrderPrefix}
            maxLength={6}
            className={`${field} uppercase`}
          />
          <p className={hint}>
            Order numbers look like {(v.orderPrefix || defaultOrderPrefix).toUpperCase()}-1001.
            Leave blank to use {defaultOrderPrefix}.
          </p>
        </div>
        <div className="max-w-xs">
          <label className={label} htmlFor="quoteValidDays">
            Quotes stay open for (days)
          </label>
          <input
            id="quoteValidDays"
            name="quoteValidDays"
            inputMode="numeric"
            defaultValue={v.quoteValidDays}
            className={field}
          />
          <p className={hint}>After this a Quote expires and can no longer be accepted.</p>
        </div>
      </fieldset>

      <fieldset className={section}>
        <legend className="px-1 text-base font-semibold">Invoices</legend>
        <div>
          <label className={label} htmlFor="invoicePaymentDetails">
            How to pay an invoice
          </label>
          <textarea
            id="invoicePaymentDetails"
            name="invoicePaymentDetails"
            defaultValue={v.invoicePaymentDetails}
            rows={4}
            maxLength={500}
            placeholder={"Bank transfer to\nAccount name\nBSB 000-000\nAccount 0000 0000"}
            className={field}
          />
          <p className={hint}>
            Printed on every invoice with your ABN. Both are needed before you can send one.
          </p>
        </div>
      </fieldset>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-neutral-900 px-4 py-3 text-base font-medium text-white disabled:opacity-60 sm:w-auto"
      >
        {pending ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
