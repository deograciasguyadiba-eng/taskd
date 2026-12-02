import { z } from 'zod';

export const CreateTaskSchema = z.object({
  offerId: z.string().uuid('Invalid offer ID'),
  name: z.string().min(3, 'Name must be at least 3 characters').max(200, 'Name too long'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  budgetMin: z.number().int().nonnegative('Budget min must be >= 0'),
  budgetMax: z.number().int().nonnegative('Budget max must be >= 0'),
  deadline: z.string().datetime('Deadline must be a valid date'),
  skills: z.array(z.string().uuid('Invalid skill ID')).optional(),
});

export const UpdateTaskSchema = z.object({
  name: z.string().min(3).max(200).optional(),
  description: z.string().min(10).optional(),
  budgetMin: z.number().int().nonnegative().optional(),
  budgetMax: z.number().int().nonnegative().optional(),
  deadline: z.string().datetime().optional(),
  status: z.enum(['draft', 'published', 'in_selection', 'assigned', 'completed', 'cancelled']).optional(),
});

export type CreateTaskDto = z.infer<typeof CreateTaskSchema>;
export type UpdateTaskDto = z.infer<typeof UpdateTaskSchema>;
