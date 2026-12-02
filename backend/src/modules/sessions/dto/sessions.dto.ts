import { z } from 'zod';

export const RevokeSessionSchema = z.object({
  sessionId: z.string().uuid('Invalid session ID'),
});

export type RevokeSessionDto = z.infer<typeof RevokeSessionSchema>;
