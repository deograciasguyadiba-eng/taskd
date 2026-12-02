import { z } from 'zod';

export const CreateReportSchema = z.object({
  targetType: z.enum(['user', 'offer', 'task', 'mission', 'message']),
  targetId: z.string().uuid('Invalid target ID'),
  reason: z.string().min(1, 'Reason is required').max(1000, 'Reason too long'),
});

export type CreateReportDto = z.infer<typeof CreateReportSchema>;
