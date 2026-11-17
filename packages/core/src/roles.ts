/**
 * Roles of a member in an organization, highest first (docs/product/surfaces.md, "Roles in a company").
 * The database decides what a role may do; this is for the interface, which hides what would be refused anyway.
 */
export const ROLES = ['owner', 'admin', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Does `role` reach `min`? An unknown role reaches nothing, and nothing reaches an unknown minimum. */
export function hasRole(role: string | null | undefined, min: Role): boolean {
  const have = ROLES.indexOf(role as Role);
  const need = ROLES.indexOf(min);
  return have !== -1 && need !== -1 && have <= need;
}

/**
 * The roles `actor` may give to, or take from, a member who is now `target`. Mirrors console_member_set_role: admins
 * and owners change roles; only an owner makes or unmakes an owner. Empty when the actor may not touch this member.
 */
export function assignableRoles(actor: string | null | undefined, target: Role): Role[] {
  if (!hasRole(actor, 'admin')) return [];
  if (actor === 'owner') return [...ROLES];
  return target === 'owner' ? [] : ROLES.filter((role) => role !== 'owner');
}

/** The roles an invitation may carry: never owner, which only we hand out. */
export const INVITABLE_ROLES = ['admin', 'editor', 'viewer'] as const satisfies readonly Role[];
