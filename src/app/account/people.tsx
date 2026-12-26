"use client";

import { useActionState } from "react";
import {
  SPEND_LIMIT_PERIODS,
  SPEND_LIMIT_PERIOD_LABELS,
  type SpendLimitPeriod,
} from "@/domain/accounts";
import {
  addOrdererAction,
  updateOrdererAction,
  type PeopleState,
} from "./actions";

const initial: PeopleState = { error: null, saved: false };
const input = "w-full rounded-md border border-neutral-300 px-3 py-2 text-base";

export type PersonRow = {
  id: string;
  name: string;
  email: string;
  authorised: boolean;
  isAccountAdmin: boolean;
  /** Dollars as typed, e.g. "50.00", or "" for no limit. */
  spendLimit: string;
  spendLimitPeriod: SpendLimitPeriod | null;
  isYou: boolean;
};

function LimitFields({ limit, period }: { limit: string; period: SpendLimitPeriod | null }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
      <label className="space-y-1 text-sm">
        <span className="block font-medium">Spend Limit ($)</span>
        <input
          name="spendLimit"
          defaultValue={limit}
          inputMode="decimal"
          placeholder="No limit"
          className={input}
        />
      </label>
      <select
        name="spendLimitPeriod"
        defaultValue={period ?? "per_week"}
        aria-label="Spend Limit period"
        className="rounded-md border border-neutral-300 px-2 py-2 text-base"
      >
        {SPEND_LIMIT_PERIODS.map((p) => (
          <option key={p} value={p}>
            {SPEND_LIMIT_PERIOD_LABELS[p]}
          </option>
        ))}
      </select>
    </div>
  );
}

function Ticks({ authorised, admin, locked }: { authorised: boolean; admin: boolean; locked: boolean }) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" name="authorised" defaultChecked={authorised} disabled={locked} />
        May charge to our invoice
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="isAccountAdmin" defaultChecked={admin} disabled={locked} />
        Account admin
      </label>
      {/* A disabled checkbox is not submitted, so carry its value for yourself. */}
      {locked && (
        <>
          <input type="hidden" name="authorised" value="on" />
          <input type="hidden" name="isAccountAdmin" value="on" />
        </>
      )}
    </div>
  );
}

export function PersonForm({ person }: { person: PersonRow }) {
  const [state, action, pending] = useActionState(updateOrdererAction, initial);
  return (
    <form action={action} className="space-y-3 p-4">
      <input type="hidden" name="ordererId" value={person.id} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <input
          name="name"
          defaultValue={person.name}
          aria-label="Name"
          className="-ml-1 w-full min-w-0 rounded-md border border-transparent px-1 py-0.5 text-base font-medium hover:border-neutral-300 sm:w-auto sm:flex-1"
        />
        <span className="text-sm text-neutral-500">
          {person.email}
          {person.isYou && " (you)"}
        </span>
      </div>
      <Ticks authorised={person.authorised} admin={person.isAccountAdmin} locked={person.isYou} />
      <LimitFields limit={person.spendLimit} period={person.spendLimitPeriod} />
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        {state.error && <p className="text-sm text-red-700">{state.error}</p>}
        {state.saved && !state.error && <p className="text-sm text-green-700">Saved</p>}
      </div>
    </form>
  );
}

export function AddPersonForm() {
  const [state, action, pending] = useActionState(addOrdererAction, initial);
  return (
    <form
      action={action}
      className="space-y-3 rounded-xl border border-dashed border-neutral-300 p-4"
    >
      <p className="text-sm font-medium">Add someone</p>
      <input name="name" placeholder="Name" required className={input} aria-label="Name" />
      <input
        name="email"
        type="email"
        placeholder="Work email"
        required
        className={input}
        aria-label="Work email"
      />
      <Ticks authorised admin={false} locked={false} />
      <LimitFields limit="" period={null} />
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      {state.saved && !state.error && (
        <p className="text-sm text-green-700">
          Added. They can now sign in with that email.
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {pending ? "Adding…" : "Add"}
      </button>
    </form>
  );
}
