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
const input = "field";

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
        className="field w-auto"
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
    <details>
      <summary className="flex min-h-11 items-center justify-between gap-3 p-4">
        <span className="min-w-0">
          <span className="block font-medium">
            {person.name}
            {person.isYou && <span className="font-normal text-neutral-500"> (you)</span>}
          </span>
          <span className="block truncate text-sm text-neutral-600">{person.email}</span>
        </span>
        <span className="shrink-0 text-right text-sm text-neutral-600">
          {person.authorised ? "Can use the invoice" : "Card only"}
          <span className="link block">Change</span>
        </span>
      </summary>
      <form action={action} className="space-y-4 px-4 pb-4">
        <input type="hidden" name="ordererId" value={person.id} />
        <label className="block space-y-1 text-sm">
          <span className="block font-medium">Name</span>
          <input name="name" defaultValue={person.name} className={input} />
        </label>
        <Ticks authorised={person.authorised} admin={person.isAccountAdmin} locked={person.isYou} />
        <LimitFields limit={person.spendLimit} period={person.spendLimitPeriod} />
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="btn-secondary"
          >
            {pending ? "Saving…" : "Save"}
          </button>
          {state.error && <p className="text-sm text-red-700">{state.error}</p>}
          {state.saved && !state.error && <p className="text-sm text-green-700">Saved</p>}
        </div>
      </form>
    </details>
  );
}

export function AddPersonForm() {
  const [state, action, pending] = useActionState(addOrdererAction, initial);
  return (
    <details className="card">
      <summary className="link flex min-h-11 items-center p-4">+ Add someone</summary>
      <form action={action} className="space-y-4 px-4 pb-4">
        <label className="block space-y-1 text-sm">
          <span className="block font-medium">Name</span>
          <input name="name" required className={input} />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="block font-medium">Work email</span>
          <input name="email" type="email" required className={input} />
        </label>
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
          className="btn-primary"
        >
          {pending ? "Adding…" : "Add"}
        </button>
      </form>
    </details>
  );
}
