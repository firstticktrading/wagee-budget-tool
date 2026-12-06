"use client";

import { useActionState } from "react";
import { requestSignIn, type RequestState } from "./actions";

const initial: RequestState = { sent: false, error: null };

export function SignInForm() {
  const [state, action, pending] = useActionState(requestSignIn, initial);

  if (state.sent) {
    return (
      <p className="rounded-md border border-neutral-200 bg-neutral-50 p-4 text-sm">
        If that email is set up with us, a sign-in link is on its way. It works
        once and expires in 15 minutes.
      </p>
    );
  }

  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm font-medium" htmlFor="email">
        Email address
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        className="w-full rounded-md border border-neutral-300 px-3 py-2 text-base"
      />
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
    </form>
  );
}
