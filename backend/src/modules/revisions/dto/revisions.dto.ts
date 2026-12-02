import { z } from 'zod';

export const CreateRevisionSchema = z.object({
  deliveryId: z.string().uuid('Invalid delivery ID'),
  reason: z.string().min(1, 'Reason is required').max(1000, 'Reason too long'),
});

export type CreateRevisionDto = z.infer<typeof CreateRevisionSchema>;
