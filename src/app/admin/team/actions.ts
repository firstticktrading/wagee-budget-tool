"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { ASSIGNABLE_ROLES } from "@/domain/team";
import { requireManager } from "@/lib/auth/session";
import { addTeamMember, updateTeamMember } from "@/lib/team/core";

/** Who can sign in for the cafe. Each action checks for a Manager itself. */

export type TeamState = { error: string | null; saved: boolean };

const NewPerson = z.object({
  name: z.string().trim().min(1, "Enter their name").max(100),
  email: z.string().trim().pipe(z.email("Enter their email address")),
  role: z.enum(ASSIGNABLE_ROLES, "Choose Staff or Manager"),
});

export async function addTeamMemberAction(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const manager = await requireManager();
  const parsed = NewPerson.safeParse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
    role: formData.get("role"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message, saved: false };

  const result = await addTeamMember(getDb(), manager.cafeId, parsed.data);
  if (!result.ok) return { error: result.error, saved: false };
  revalidatePath("/admin/team");
  return { error: null, saved: true };
}

const CHANGES = {
  staff: { role: "staff" },
  manager: { role: "manager" },
  off: { active: false },
  on: { active: true },
} as const;

export async function updateTeamMemberAction(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const manager = await requireManager();
  const id = z.uuid().safeParse(formData.get("staffUserId"));
  const change = z.enum(["staff", "manager", "off", "on"]).safeParse(formData.get("change"));
  if (!id.success || !change.success) return { error: "Missing who or what to change", saved: false };

  const result = await updateTeamMember(getDb(), manager, id.data, CHANGES[change.data]);
  if (!result.ok) return { error: result.error, saved: false };
  revalidatePath("/admin/team");
  return { error: null, saved: true };
}
