"use client";

import Link from "next/link";
import { useActionState } from "react";
import { applyAction, type ApplyState } from "../actions";

const initial: ApplyState = { applied: false, error: null };

const input = "field";
const label = "block text-sm font-medium";

export function ApplyForm() {
  const [state, action, pending] = useActionState(applyAction, initial);

  if (state.applied) {
    return (
      <div className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm">
        <p className="font-medium">Thanks, your application is in.</p>
        <p>
          We&rsquo;ll look it over and let you know. In the meantime you can{" "}
          <Link href="/signin" className="link">
            sign in
          </Link>{" "}
          with the email you gave to see where it stands.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <Field name="businessName" text="Business name" required autoComplete="organization" />
      <Field name="abn" text="ABN (optional)" inputMode="numeric" />
      <Field name="contactName" text="Your name" required autoComplete="name" />
      <Field name="contactEmail" text="Your work email" type="email" required autoComplete="email" />
      <Field name="contactPhone" text="Phone (optional)" type="tel" autoComplete="tel" />
      <Field name="addressLine1" text="Street address (optional)" autoComplete="address-line1" />
      <div className="grid grid-cols-[2fr_1fr] gap-3">
        <Field name="suburb" text="Suburb" autoComplete="address-level2" />
        <Field name="postcode" text="Postcode" inputMode="numeric" autoComplete="postal-code" />
      </div>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="btn-primary w-full"
      >
        {pending ? "Sending…" : "Apply for an Account"}
      </button>
    </form>
  );
}

function Field({
  name,
  text,
  ...rest
}: { name: string; text: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1">
      <label htmlFor={name} className={label}>
        {text}
      </label>
      <input id={name} name={name} className={input} {...rest} />
    </div>
  );
}
