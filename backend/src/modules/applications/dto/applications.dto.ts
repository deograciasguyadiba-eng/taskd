import { z } from 'zod';

export const CreateApplicationSchema = z.object({
  taskId: z.string().uuid('Invalid task ID'),
  message: z.string().max(1000, 'Message too long').optional(),
});

export const UpdateApplicationSchema = z.object({
  status: z.enum(['pending', 'shortlisted', 'rejected', 'hired']),
});

export const SubmitQuizAttemptSchema = z.object({
  quizId: z.string().uuid('Invalid quiz ID'),
  answers: z.record(z.string(), z.string()),
  timeSpentSeconds: z.number().int().nonnegative(),
});

export type CreateApplicationDto = z.infer<typeof CreateApplicationSchema>;
export type UpdateApplicationDto = z.infer<typeof UpdateApplicationSchema>;
export type SubmitQuizAttemptDto = z.infer<typeof SubmitQuizAttemptSchema>;
