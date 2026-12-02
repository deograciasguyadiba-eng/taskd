import { z } from 'zod';

export const CreateExperienceSchema = z.object({
  name: z.string().min(1, 'Name is required').max(200, 'Name too long'),
  startMonth: z.number().int().min(1, 'Month must be between 1 and 12').max(12),
  startYear: z.number().int().min(1900, 'Year must be >= 1900'),
  endMonth: z.number().int().min(1, 'Month must be between 1 and 12').max(12).optional(),
  endYear: z.number().int().min(1900, 'Year must be >= 1900').optional(),
  activity: z.string().min(1, 'Activity is required'),
});

export const UpdateExperienceSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  startMonth: z.number().int().min(1).max(12).optional(),
  startYear: z.number().int().min(1900).optional(),
  endMonth: z.number().int().min(1).max(12).optional(),
  endYear: z.number().int().min(1900).optional(),
  activity: z.string().min(1).optional(),
});

export const AddSkillSchema = z.object({
  skillId: z.string().uuid('Invalid skill ID'),
  context: z.string().optional(),
});

export type CreateExperienceDto = z.infer<typeof CreateExperienceSchema>;
export type UpdateExperienceDto = z.infer<typeof UpdateExperienceSchema>;
export type AddSkillDto = z.infer<typeof AddSkillSchema>;
