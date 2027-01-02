"use client";

import { useFormStatus } from "react-dom";

/** Locks on the first press: signing in can take seconds, and a second press finds the link used. */
export function SignInButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-primary w-full"
    >
      {pending ? "Signing in…" : "Sign in"}
    </button>
  );
}
