import { z } from 'zod';
import { ACCENTS, THEMES } from '../constants.js';
import { PASSWORD_MAX_LENGTH, passwordProblems } from '../password.js';
import { AvatarColorSchema, DisplayNameSchema } from './auth.js';

export const UpdateProfileRequestSchema = z
  .object({
    displayName: DisplayNameSchema.optional(),
    avatarColor: AvatarColorSchema.optional(),
  })
  .refine((v) => v.displayName !== undefined || v.avatarColor !== undefined, {
    message: 'Nothing to update.',
  });
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const ChangePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.').max(PASSWORD_MAX_LENGTH),
    newPassword: z.string().max(PASSWORD_MAX_LENGTH),
  })
  .superRefine((v, ctx) => {
    for (const message of passwordProblems(v.newPassword)) {
      ctx.addIssue({ code: 'custom', path: ['newPassword'], message });
    }
    if (v.newPassword === v.currentPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: 'Choose a password different from the current one.',
      });
    }
  });
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const OWNED_ROOM_ACTIONS = ['transfer', 'delete'] as const;

export const DeleteAccountRequestSchema = z.object({
  /** Required for accounts with a SyncLab password; Clerk accounts are confirmed by their session. */
  password: z
    .string()
    .min(1, 'Enter your password to confirm.')
    .max(PASSWORD_MAX_LENGTH)
    .optional(),
  /** What to do with rooms this user owns: hand them to the longest-standing editor, or delete them. */
  ownedRooms: z.enum(OWNED_ROOM_ACTIONS),
});
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;

export const PreferencesSchema = z.object({
  theme: z.enum(THEMES),
  accent: z.enum(ACCENTS),
  editorFontSize: z.number().int().min(10).max(24),
  editorWordWrap: z.boolean(),
  editorMinimap: z.boolean(),
  editorTabSize: z.union([z.literal(2), z.literal(4), z.literal(8)]),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export const UpdatePreferencesRequestSchema = PreferencesSchema.partial().refine(
  (v) => Object.keys(v).length > 0,
  { message: 'Nothing to update.' },
);
export type UpdatePreferencesRequest = z.infer<typeof UpdatePreferencesRequestSchema>;

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  accent: 'blue',
  editorFontSize: 14,
  editorWordWrap: false,
  editorMinimap: false,
  editorTabSize: 2,
};
