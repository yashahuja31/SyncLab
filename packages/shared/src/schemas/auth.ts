import { z } from 'zod';
import { AVATAR_COLOR_COUNT } from '../constants.js';
import { PASSWORD_MAX_LENGTH, passwordProblems } from '../password.js';

export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{1,30})[a-z0-9]$/;

export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    USERNAME_PATTERN,
    'Use 3–32 lowercase letters, numbers, hyphens or underscores, starting and ending with a letter or number.',
  );

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address.'));

export const DisplayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a display name.')
  .max(64, 'Use at most 64 characters.');

export const AvatarColorSchema = z
  .number()
  .int()
  .min(0)
  .max(AVATAR_COLOR_COUNT - 1);

export const RegisterRequestSchema = z
  .object({
    username: UsernameSchema,
    email: EmailSchema,
    password: z.string().max(PASSWORD_MAX_LENGTH),
    displayName: DisplayNameSchema.optional(),
  })
  .superRefine((v, ctx) => {
    for (const message of passwordProblems(v.password, { username: v.username, email: v.email })) {
      ctx.addIssue({ code: 'custom', path: ['password'], message });
    }
  });
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  /** Username or email. */
  identifier: z.string().trim().toLowerCase().min(1, 'Enter your username or email.').max(254),
  password: z.string().min(1, 'Enter your password.').max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const PublicUserSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  avatarColor: z.number().int(),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const AUTH_PROVIDERS = ['local', 'clerk'] as const;

export const MeSchema = PublicUserSchema.extend({
  /** "clerk" accounts sign in through Clerk and have no SyncLab password. */
  authProvider: z.enum(AUTH_PROVIDERS),
  email: z.string(),
  createdAt: z.iso.datetime(),
});
export type Me = z.infer<typeof MeSchema>;

export const AuthResponseSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  user: MeSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
