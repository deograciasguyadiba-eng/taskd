import { z } from 'zod';

export const ListAuditLogsSchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
  actorId: z.string().uuid().optional(),
  action: z.string().optional(),
  targetType: z.string().optional(),
});

export type ListAuditLogsDto = z.infer<typeof ListAuditLogsSchema>;
