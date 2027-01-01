/**
 * Who at the cafe may do what. The database keeps three roles; there are two
 * levels. An owner is a Manager nobody can demote or switch off, so the cafe
 * can never lock itself out.
 */

export const STAFF_ROLES = ["owner", "manager", "staff"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** What a Manager can give someone. Nobody is made an owner from the admin. */
export const ASSIGNABLE_ROLES = ["staff", "manager"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Owner",
  manager: "Manager",
  staff: "Staff",
};

export function isManager(role: StaffRole): boolean {
  return role === "owner" || role === "manager";
}
