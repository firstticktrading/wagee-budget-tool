"use client";

import { useActionState } from "react";
import type { StaffRole } from "@/domain/team";
import { addTeamMemberAction, updateTeamMemberAction, type TeamState } from "./actions";

const initial: TeamState = { error: null, saved: false };
const input = "w-full rounded-md border border-neutral-300 px-3 py-2 text-base";
const button = "rounded-md border border-neutral-300 px-3 py-1.5 text-sm disabled:opacity-60";

export function AccessButtons({ id, role, active }: { id: string; role: StaffRole; active: boolean }) {
  const [state, action, pending] = useActionState(updateTeamMemberAction, initial);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="staffUserId" value={id} />
      {active && (
        <button name="change" value={role === "manager" ? "staff" : "manager"} disabled={pending} className={button}>
          {role === "manager" ? "Make staff" : "Make manager"}
        </button>
      )}
      <button name="change" value={active ? "off" : "on"} disabled={pending} className={button}>
        {active ? "Turn off login" : "Turn on login"}
      </button>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export function AddTeamMemberForm() {
  const [state, action, pending] = useActionState(addTeamMemberAction, initial);
  return (
    <form action={action} className="max-w-md space-y-3 rounded-xl border border-dashed border-neutral-300 p-4">
      <p className="text-sm font-medium">Add someone</p>
      <input name="name" placeholder="Name" aria-label="Name" required maxLength={100} className={input} />
      <input name="email" type="email" placeholder="Email" aria-label="Email" required className={input} />
      <fieldset className="space-y-2 text-sm">
        <legend className="sr-only">What they can do</legend>
        <label className="flex items-baseline gap-2">
          <input type="radio" name="role" value="staff" defaultChecked />
          <span>
            <span className="font-medium">Staff.</span> Can see orders and mark them as cooking, ready and so on.
          </span>
        </label>
        <label className="flex items-baseline gap-2">
          <input type="radio" name="role" value="manager" />
          <span>
            <span className="font-medium">Manager.</span> Can do everything, including approving businesses and refunds.
          </span>
        </label>
      </fieldset>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      {state.saved && <p className="text-sm text-green-700">Added. They can now sign in with that email.</p>}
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
