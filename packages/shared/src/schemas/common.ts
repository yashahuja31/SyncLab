import { z } from 'zod';

/** Every error response from the API has this shape. */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const UuidSchema = z.uuid();

export const RoomIdParamsSchema = z.object({ id: z.uuid() });
export const MemberParamsSchema = z.object({ id: z.uuid(), userId: z.uuid() });
