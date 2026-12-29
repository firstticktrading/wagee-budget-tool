import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { ROLE_LABELS } from "@/domain/team";
import { requireManager } from "@/lib/auth/session";
import { listTeam } from "@/lib/team/core";
import { AccessButtons, AddTeamMemberForm } from "./controls";

export default function TeamPage() {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <Team />
    </Suspense>
  );
}

async function Team() {
  await connection();
  const manager = await requireManager();
  const team = await listTeam(getDb(), manager.cafeId);

  return (
    <main className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Who can sign in for the cafe. Staff only see orders. Managers can do everything.
        </p>
      </header>
      <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
        {team.map((person) => (
          <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="font-medium">
                {person.name}
                {person.id === manager.staffUserId && <span className="text-neutral-500"> (you)</span>}
              </p>
              <p className="break-words text-sm text-neutral-600">
                {person.email} · {ROLE_LABELS[person.role]}
                {!person.active && " · Login off"}
              </p>
            </div>
            {person.role !== "owner" && person.id !== manager.staffUserId && (
              <AccessButtons id={person.id} role={person.role} active={person.active} />
            )}
          </li>
        ))}
      </ul>
      <AddTeamMemberForm />
    </main>
  );
}
