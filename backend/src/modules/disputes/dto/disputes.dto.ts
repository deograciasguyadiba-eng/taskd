import { z } from 'zod';

export const CreateDisputeSchema = z.object({
  missionId: z.string().uuid('Invalid mission ID'),
  reason: z.string().min(1, 'Reason is required').max(1000, 'Reason too long'),
});

export const DecideDisputeSchema = z.object({
  decision: z.enum(['resolved', 'closed']),
  decisionReason: z.string().optional(),
});

export type CreateDisputeDto = z.infer<typeof CreateDisputeSchema>;
export type DecideDisputeDto = z.infer<typeof DecideDisputeSchema>;
