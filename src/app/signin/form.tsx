"use client";

import { useActionState } from "react";
import { requestSignIn, type RequestState } from "./actions";

const initial: RequestState = { sent: false, error: null };

export function SignInForm({ askTestSiteCode = false }: { askTestSiteCode?: boolean }) {
  const [state, action, pending] = useActionState(requestSignIn, initial);

  if (state.sent && state.previewLink) {
    return (
      <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm">
        <p>
          Test site: email is not set up yet, so here is the sign-in link instead.
          It works once and expires in 15 minutes.
        </p>
        <a
          href={state.previewLink}
          className="inline-block rounded-md bg-neutral-900 px-4 py-2 font-medium text-white"
        >
          Open sign-in link
        </a>
      </div>
    );
  }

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
      {askTestSiteCode && (
        <>
          <label className="block text-sm font-medium" htmlFor="testSiteCode">
            Test site code
          </label>
          <input
            id="testSiteCode"
            name="testSiteCode"
            type="password"
            autoComplete="off"
            className="w-full rounded-md border border-neutral-300 px-3 py-2 text-base"
          />
        </>
      )}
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
