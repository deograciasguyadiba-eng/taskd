import { z } from 'zod';

export const CreateSkillSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100, 'Name too long'),
  category: z.string().min(2, 'Category must be at least 2 characters').max(50, 'Category too long'),
});

export const UpdateSkillSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  category: z.string().min(2).max(50).optional(),
  isActive: z.boolean().optional(),
});

export type CreateSkillDto = z.infer<typeof CreateSkillSchema>;
export type UpdateSkillDto = z.infer<typeof UpdateSkillSchema>;
