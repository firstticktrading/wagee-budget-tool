"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import type { FormState } from "@/app/admin/menu/actions";
import { MODE_LABELS, PRICING_MODES } from "@/domain/pricing";

export type PackageFormValues = {
  id?: string;
  name: string;
  description: string;
  category: string;
  allergens: string;
  mode: (typeof PRICING_MODES)[number];
  price: string;
  serves: string;
  leadTimeDays: number;
  minQuantity: number;
  active: boolean;
  choiceGroup: string;
  choiceLines: string;
};

const field = "w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";
const label = "block text-sm font-medium text-neutral-800";
const hint = "mt-1 text-xs text-neutral-500";

export function PackageForm({
  action,
  values,
  categories,
  submitLabel,
}: {
  action: (prev: FormState, data: FormData) => Promise<FormState>;
  values: PackageFormValues;
  categories: string[];
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, { error: null });

  return (
    <form
      action={formAction}
      // Submitted by hand because React empties a form once its action
      // returns, which would lose everything typed when one field is refused.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="space-y-6"
    >
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}

      {state.error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.error}
        </p>
      ) : null}

      <div className="space-y-4">
        <div>
          <label className={label} htmlFor="name">
            Name
          </label>
          <input id="name" name="name" defaultValue={values.name} className={field} required />
        </div>

        <div>
          <label className={label} htmlFor="description">
            Description
          </label>
          <textarea
            id="description"
            name="description"
            defaultValue={values.description}
            rows={3}
            className={field}
          />
          <p className={hint}>Shown to the customer under the name.</p>
        </div>

        <div>
          <label className={label} htmlFor="category">
            Category
          </label>
          <input
            id="category"
            name="category"
            defaultValue={values.category}
            list="categories"
            className={field}
            required
          />
          <datalist id="categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <p className={hint}>Pick one you already use, or type a new one.</p>
        </div>

        <div>
          <label className={label} htmlFor="allergens">
            Allergens
          </label>
          <input
            id="allergens"
            name="allergens"
            defaultValue={values.allergens}
            placeholder="Gluten, egg, dairy"
            className={field}
          />
          <p className={hint}>
            Shown to the customer on this item. If you leave it blank, they see nothing
            about allergens.
          </p>
        </div>
      </div>

      <fieldset className="space-y-4 rounded-xl border border-neutral-200 p-4">
        <legend className="px-1 text-sm font-semibold">Price</legend>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="mode">
              Sold
            </label>
            <select id="mode" name="mode" defaultValue={values.mode} className={field}>
              {PRICING_MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={label} htmlFor="price">
              Price
            </label>
            <input
              id="price"
              name="price"
              defaultValue={values.price}
              inputMode="decimal"
              placeholder="9.50"
              className={field}
              required
            />
            <p className={hint}>In dollars, e.g. 9.50</p>
          </div>
        </div>

        <div>
          <label className={label} htmlFor="serves">
            Feeds how many
          </label>
          <input
            id="serves"
            name="serves"
            defaultValue={values.serves}
            inputMode="numeric"
            placeholder="e.g. 10"
            className={field}
          />
          <p className={hint}>
            How many people one platter or one kilo feeds. Leave blank if you do not
            know yet &mdash; but the kitchen&rsquo;s daily capacity cannot count this
            item until you fill it in. Ignored for per-person items.
          </p>
        </div>
      </fieldset>

      <fieldset className="space-y-4 rounded-xl border border-neutral-200 p-4">
        <legend className="px-1 text-sm font-semibold">Ordering rules</legend>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="leadTimeDays">
              Days notice
            </label>
            <input
              id="leadTimeDays"
              name="leadTimeDays"
              type="number"
              min={1}
              max={30}
              defaultValue={values.leadTimeDays}
              className={field}
            />
            <p className={hint}>1 means next day.</p>
          </div>

          <div>
            <label className={label} htmlFor="minQuantity">
              Minimum order
            </label>
            <input
              id="minQuantity"
              name="minQuantity"
              type="number"
              min={1}
              defaultValue={values.minQuantity}
              className={field}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4 rounded-xl border border-neutral-200 p-4">
        <legend className="px-1 text-sm font-semibold">Choices</legend>

        <div>
          <label className={label} htmlFor="choiceGroup">
            What are they choosing
          </label>
          <input
            id="choiceGroup"
            name="choiceGroup"
            defaultValue={values.choiceGroup}
            placeholder="Filling"
            className={field}
          />
        </div>

        <div>
          <label className={label} htmlFor="choiceLines">
            The choices
          </label>
          <textarea
            id="choiceLines"
            name="choiceLines"
            defaultValue={values.choiceLines}
            rows={6}
            placeholder={"Chicken Schnitz\nFalafel\nGluten free +2.50"}
            className={`${field} font-mono text-sm`}
          />
          <p className={hint}>
            One per line. Leave both blank if there is nothing to choose. To charge
            more or less for a choice, end the line with a signed amount:{" "}
            <span className="font-mono">Gluten free +2.50</span>. Changing these never
            alters what a past order recorded.
          </p>
        </div>
      </fieldset>

      <label className="flex items-center gap-3 rounded-xl border border-neutral-200 p-4">
        <input
          type="checkbox"
          name="active"
          defaultChecked={values.active}
          className="h-5 w-5"
        />
        <span>
          <span className="block text-sm font-medium">On the menu</span>
          <span className="block text-xs text-neutral-500">
            Turn off to retire it. Past orders keep it.
          </span>
        </span>
      </label>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-neutral-900 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : submitLabel}
        </button>
        <Link href="/admin/menu" className="text-sm text-neutral-600 underline">
          Cancel
        </Link>
      </div>
    </form>
  );
}
