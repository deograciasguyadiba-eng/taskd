import { z } from 'zod';

export const AssignRoleSchema = z.object({
  role: z.enum(['DELEGUER', 'COLLABORATEUR', 'ADMIN']),
});

export const ListRolesSchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
});

export type AssignRoleDto = z.infer<typeof AssignRoleSchema>;
export type ListRolesDto = z.infer<typeof ListRolesSchema>;
