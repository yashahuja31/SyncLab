import { z } from 'zod';

export const ASSISTANT_PROVIDERS = ['openai', 'anthropic', 'gemini'] as const;
export const AssistantProviderSchema = z.enum(ASSISTANT_PROVIDERS);
export type AssistantProvider = z.infer<typeof AssistantProviderSchema>;

export const ASSISTANT_AGENTS = ['chat', 'explain', 'review', 'fix', 'tests'] as const;
export const AssistantAgentSchema = z.enum(ASSISTANT_AGENTS);
export type AssistantAgent = z.infer<typeof AssistantAgentSchema>;

export const CreateAssistantConnectionSchema = z.object({
  name: z.string().trim().min(1).max(64),
  provider: AssistantProviderSchema,
  model: z.string().trim().min(1).max(128),
  apiKey: z.string().trim().min(8).max(4096),
});
export type CreateAssistantConnection = z.infer<typeof CreateAssistantConnectionSchema>;

export const AssistantSharingSchema = z.discriminatedUnion('access', [
  z.object({ access: z.literal('private') }),
  z.object({ access: z.literal('room') }),
  z.object({
    access: z.literal('members'),
    userIds: z
      .array(z.uuid())
      .min(1)
      .max(25)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
]);
export type AssistantSharing = z.infer<typeof AssistantSharingSchema>;

export const AssistantConnectionViewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  provider: AssistantProviderSchema,
  model: z.string(),
  ownerId: z.uuid(),
  ownerName: z.string(),
  canManage: z.boolean(),
  sharing: z.object({
    access: z.enum(['private', 'room', 'members']),
    userIds: z.array(z.uuid()),
  }),
});
export type AssistantConnectionView = z.infer<typeof AssistantConnectionViewSchema>;

export const AssistantConnectionSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  provider: AssistantProviderSchema,
  model: z.string(),
  createdAt: z.iso.datetime(),
});
export type AssistantConnectionSummary = z.infer<typeof AssistantConnectionSummarySchema>;

export const AssistantContextFileSchema = z.object({
  path: z.string().min(1).max(1024),
  content: z.string().max(180_000),
});

export const AssistantChatRequestSchema = z
  .object({
    connectionId: z.uuid(),
    agent: AssistantAgentSchema,
    prompt: z.string().trim().min(1).max(12_000),
    activeFilePath: z.string().max(1024).nullable(),
    files: z.array(AssistantContextFileSchema).max(100),
  })
  .superRefine((value, ctx) => {
    const bytes = value.files.reduce(
      (sum, file) =>
        sum +
        new TextEncoder().encode(file.path).byteLength +
        new TextEncoder().encode(file.content).byteLength,
      0,
    );
    if (bytes > 180_000) {
      ctx.addIssue({ code: 'custom', message: 'Keep assistant project context under 180 KB.' });
    }
  });
export type AssistantChatRequest = z.infer<typeof AssistantChatRequestSchema>;

export const AssistantChatResponseSchema = z.object({ reply: z.string() });
