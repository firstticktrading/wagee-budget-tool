"use client";

import { useActionState } from "react";
import type { SlotsFormState } from "@/app/admin/slots/actions";
import { DEFAULT_GENERATE_DAYS, MAX_GENERATE_DAYS, WEEKDAY_NAMES } from "@/domain/slot-templates";

type Action = (prev: SlotsFormState, data: FormData) => Promise<SlotsFormState>;

const initial: SlotsFormState = { error: null, message: null, attempt: 0 };
const field = "w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-base";
const label = "block text-xs font-medium text-neutral-700";
const button =
  "rounded-lg bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50";

function Feedback({ state }: { state: SlotsFormState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800">
        {state.message}
      </p>
    );
  }
  return null;
}

export type TemplateValues = {
  id?: string;
  weekday: number;
  startTime: string;
  endTime: string;
  capacityServes: number;
  maxOrders: number;
  cutoffHoursBefore: number;
  active: boolean;
};

/** One weekly Slot Template: add a new one, or change an existing one. */
export function TemplateForm({
  action,
  values,
  submitLabel,
}: {
  action: Action;
  values: TemplateValues;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, initial);
  // A new-template form starts empty again after each successful add.
  const key = values.id ? undefined : state.message ? state.attempt : undefined;

  return (
    <form key={key} action={formAction} className="space-y-2">
      {values.id ? <input type="hidden" name="templateId" value={values.id} /> : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-7 sm:items-end">
        <div className="col-span-2 sm:col-span-1">
          <label className={label}>
            Day
            <select name="weekday" defaultValue={values.weekday} className={field}>
              {WEEKDAY_NAMES.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={label}>
          Starts
          <input type="time" name="startTime" defaultValue={values.startTime.slice(0, 5)} className={field} required />
        </label>
        <label className={label}>
          Ends
          <input type="time" name="endTime" defaultValue={values.endTime.slice(0, 5)} className={field} required />
        </label>
        <label className={label}>
          Servings
          <input name="capacityServes" inputMode="numeric" defaultValue={values.capacityServes} className={field} required />
        </label>
        <label className={label}>
          Orders
          <input name="maxOrders" inputMode="numeric" defaultValue={values.maxOrders} className={field} required />
        </label>
        <label className={label}>
          Cutoff (hours before)
          <input
            name="cutoffHoursBefore"
            inputMode="numeric"
            defaultValue={values.cutoffHoursBefore}
            className={field}
            required
          />
        </label>
        <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-start">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="active" defaultChecked={values.active} /> On
          </label>
          <button type="submit" className={button} disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </button>
        </div>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function GenerateForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, initial);
  return (
    <form action={formAction} className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className={label}>
          Days ahead
          <input
            name="days"
            type="number"
            min={1}
            max={MAX_GENERATE_DAYS}
            defaultValue={DEFAULT_GENERATE_DAYS}
            className={`${field} w-28`}
            required
          />
        </label>
        <button type="submit" className={button} disabled={pending}>
          {pending ? "Making slots…" : "Generate slots"}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

/** Close a run of days for a holiday, or open them again. */
export function CloseDaysForm({ action, today }: { action: Action; today: string }) {
  const [state, formAction, pending] = useActionState(action, initial);
  return (
    <form action={formAction} className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className={label}>
          First day closed
          <input type="date" name="fromDate" min={today} defaultValue={today} className={field} required />
        </label>
        <label className={label}>
          Last day closed
          <input type="date" name="toDate" min={today} className={field} required />
        </label>
        <label className={`${label} col-span-2`}>
          Note (staff only)
          <input name="note" maxLength={200} placeholder="Christmas break" className={field} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="intent" value="close" className={button} disabled={pending}>
          {pending ? "Saving…" : "Close these days"}
        </button>
        <button
          type="submit"
          name="intent"
          value="reopen"
          className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium disabled:opacity-50"
          disabled={pending}
        >
          Reopen these days
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

/** Override one Slot's Capacity, or close it. */
export function SlotForm({
  action,
  slot,
}: {
  action: Action;
  slot: { id: string; capacityServes: number; maxOrders: number; closed: boolean; note: string | null };
}) {
  const [state, formAction, pending] = useActionState(action, initial);
  return (
    <form action={formAction} className="space-y-2 pt-2">
      <input type="hidden" name="slotId" value={slot.id} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 sm:items-end">
        <label className={label}>
          Servings
          <input name="capacityServes" inputMode="numeric" defaultValue={slot.capacityServes} className={field} required />
        </label>
        <label className={label}>
          Orders
          <input name="maxOrders" inputMode="numeric" defaultValue={slot.maxOrders} className={field} required />
        </label>
        <label className={`${label} col-span-2`}>
          Note (staff only)
          <input name="note" defaultValue={slot.note ?? ""} maxLength={200} className={field} />
        </label>
        <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-start">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="closed" defaultChecked={slot.closed} /> Closed
          </label>
          <button type="submit" className={button} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      <Feedback state={state} />
    </form>
  );
}
