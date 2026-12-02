import { z } from 'zod';

export const CreateMissionSchema = z.object({
  taskId: z.string().uuid('Invalid task ID'),
  collaboratorId: z.string().uuid('Invalid collaborator ID'),
});

export const UpdateMissionStatusSchema = z.object({
  status: z.enum(['in_progress', 'delivered', 'under_revision', 'validated', 'closed', 'cancelled', 'disputed']),
});

export type CreateMissionDto = z.infer<typeof CreateMissionSchema>;
export type UpdateMissionStatusDto = z.infer<typeof UpdateMissionStatusSchema>;
