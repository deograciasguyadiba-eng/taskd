import { z } from 'zod';

export const CreateOfferSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(200, 'Title too long'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  budgetMin: z.number().int().nonnegative('Budget min must be >= 0'),
  budgetMax: z.number().int().nonnegative('Budget max must be >= 0'),
  deadline: z.string().datetime('Deadline must be a valid date'),
  visibility: z.enum(['public', 'invitation']).default('public'),
  skills: z.array(z.string().uuid('Invalid skill ID')).optional(),
});

export const UpdateOfferSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().min(10).optional(),
  budgetMin: z.number().int().nonnegative().optional(),
  budgetMax: z.number().int().nonnegative().optional(),
  deadline: z.string().datetime().optional(),
  visibility: z.enum(['public', 'invitation']).optional(),
  status: z.enum(['draft', 'published', 'in_selection', 'assigned', 'completed', 'cancelled']).optional(),
});

export type CreateOfferDto = z.infer<typeof CreateOfferSchema>;
export type UpdateOfferDto = z.infer<typeof UpdateOfferSchema>;
