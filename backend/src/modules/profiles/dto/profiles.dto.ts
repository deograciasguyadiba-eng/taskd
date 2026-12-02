import { z } from 'zod';

export const CreateProfileSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(80, 'Title must be at most 80 characters'),
  isPrimary: z.boolean().optional().default(false),
});

export const UpdateProfileSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(80, 'Title must be at most 80 characters').optional(),
  isPrimary: z.boolean().optional(),
});

export type CreateProfileDto = z.infer<typeof CreateProfileSchema>;
export type UpdateProfileDto = z.infer<typeof UpdateProfileSchema>;
