import { z } from 'zod';

export const CreateDeliverySchema = z.object({
  missionId: z.string().uuid('Invalid mission ID'),
  content: z.string().min(1, 'Content is required'),
  files: z.array(z.string().url('Invalid file URL')).optional().default([]),
});

export type CreateDeliveryDto = z.infer<typeof CreateDeliverySchema>;
