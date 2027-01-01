"use client";

import { startTransition, useActionState } from "react";
import type { FormState } from "@/app/admin/menu/actions";

/** Fills in "feeds how many" for every Package missing it, in one go. */
export function ServesForm({
  action,
  items,
}: {
  action: (prev: FormState, data: FormData) => Promise<FormState>;
  items: { id: string; name: string; unit: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, { error: null });

  return (
    <form
      action={formAction}
      // By hand, so a refused number does not empty the others: see PackageForm.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="mt-3 space-y-2"
    >
      {state.error ? (
        <p role="alert" className="font-medium text-red-800">
          {state.error}
        </p>
      ) : null}
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id}>
            <label className="flex items-center justify-between gap-3">
              <span className="min-w-0">{item.name}</span>
              <span className="flex shrink-0 items-center gap-2">
                <input
                  name={`serves:${item.id}`}
                  inputMode="numeric"
                  className="w-16 rounded-lg border border-amber-300 bg-white px-2 py-2 text-base text-neutral-900"
                />
                <span className="w-20 text-amber-800">people per {item.unit}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 rounded-lg bg-amber-900 px-4 font-medium text-white disabled:opacity-50"
      >
        {pending ? "Saving…" : "Save these numbers"}
      </button>
    </form>
  );
}
