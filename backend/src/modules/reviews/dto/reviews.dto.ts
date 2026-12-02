import { z } from 'zod';

export const CreateReviewSchema = z.object({
  missionId: z.string().uuid('Invalid mission ID'),
  targetId: z.string().uuid('Invalid target ID'),
  rating: z.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5'),
  comment: z.string().max(1000, 'Comment too long').optional(),
});

export type CreateReviewDto = z.infer<typeof CreateReviewSchema>;
