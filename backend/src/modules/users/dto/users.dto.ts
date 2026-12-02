import { z } from 'zod';

export const UpdateUserSchema = z.object({
  firstName: z.string().min(1, 'First name is required').max(100).optional(),
  lastName: z.string().min(1, 'Last name is required').max(100).optional(),
  phone: z.string().optional(),
  profession: z.string().max(100, 'Profession too long').optional(),
});

export const AssignRoleSchema = z.object({
  role: z.enum(['DELEGUER', 'COLLABORATEUR', 'ADMIN']),
});

export type UpdateUserDto = z.infer<typeof UpdateUserSchema>;
export type AssignRoleDto = z.infer<typeof AssignRoleSchema>;
