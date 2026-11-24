import type { Role } from './constants.js';

const RANK: Record<Role, number> = { owner: 3, editor: 2, viewer: 1 };

/** True when `role` is at least as privileged as `required`. */
export function hasRole(role: Role, required: Role): boolean {
  return RANK[role] >= RANK[required];
}

/** Editors and owners may change the shared document, whiteboard and run code. */
export function canWrite(role: Role): boolean {
  return hasRole(role, 'editor');
}

/** Only owners manage members, invites and the room itself. */
export function canManageRoom(role: Role): boolean {
  return role === 'owner';
}

/** Roles an owner can assign to another member. Ownership is never assigned this way. */
export const ASSIGNABLE_ROLES = ['editor', 'viewer'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];
