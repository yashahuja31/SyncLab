import { z } from 'zod';
import { LANGUAGES, ROLES } from '../constants.js';
import { ASSIGNABLE_ROLES } from '../roles.js';
import { PublicUserSchema } from './auth.js';

export const RoomNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a room name.')
  .max(80, 'Use at most 80 characters.');

export const INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{10,32}$/;
export const InviteCodeSchema = z
  .string()
  .trim()
  .regex(INVITE_CODE_PATTERN, 'That invite code is not valid.');

export const CreateRoomRequestSchema = z.object({
  name: RoomNameSchema,
  language: z.enum(LANGUAGES).default('python'),
});
export type CreateRoomRequest = z.input<typeof CreateRoomRequestSchema>;

export const RenameRoomRequestSchema = z.object({ name: RoomNameSchema });
export type RenameRoomRequest = z.infer<typeof RenameRoomRequestSchema>;

export const JoinRoomRequestSchema = z.object({ inviteCode: InviteCodeSchema });
export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

export const UpdateMemberRequestSchema = z.object({ role: z.enum(ASSIGNABLE_ROLES) });
export type UpdateMemberRequest = z.infer<typeof UpdateMemberRequestSchema>;

export const MemberSchema = z.object({
  user: PublicUserSchema,
  role: z.enum(ROLES),
  joinedAt: z.iso.datetime(),
});
export type Member = z.infer<typeof MemberSchema>;

export const RoomSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(ROLES),
  owner: PublicUserSchema,
  memberCount: z.number().int(),
  /** Up to five members for the avatar stack, owner first. */
  members: z.array(PublicUserSchema),
  createdAt: z.iso.datetime(),
  lastActivityAt: z.iso.datetime(),
});
export type RoomSummary = z.infer<typeof RoomSummarySchema>;

export const RoomDetailSchema = RoomSummarySchema.extend({
  /** Visible to the owner only; null when invites are revoked or the caller is not the owner. */
  inviteCode: z.string().nullable(),
});
export type RoomDetail = z.infer<typeof RoomDetailSchema>;

export const InviteResponseSchema = z.object({ inviteCode: z.string().nullable() });
export type InviteResponse = z.infer<typeof InviteResponseSchema>;

export const InvitePreviewSchema = z.object({
  roomId: z.uuid(),
  name: z.string(),
  owner: PublicUserSchema,
  memberCount: z.number().int(),
  alreadyMember: z.boolean(),
});
export type InvitePreview = z.infer<typeof InvitePreviewSchema>;

export const WsTicketResponseSchema = z.object({
  ticket: z.string(),
  expiresIn: z.number().int(),
});
export type WsTicketResponse = z.infer<typeof WsTicketResponseSchema>;
