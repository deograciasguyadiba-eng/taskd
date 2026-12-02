import { z } from 'zod';

export const CreateConversationSchema = z.object({
  participantId: z.string().uuid('Invalid participant ID'),
  type: z.enum(['direct', 'group']).default('direct'),
  title: z.string().max(200).optional(),
});

export const SendMessageSchema = z.object({
  conversationId: z.string().uuid('Invalid conversation ID'),
  content: z.string().min(1, 'Content is required'),
  messageType: z.enum(['text', 'file', 'system']).default('text'),
  files: z.array(z.string().url('Invalid file URL')).optional().default([]),
});

export const MarkMessageReadSchema = z.object({
  messageId: z.string().uuid('Invalid message ID'),
});

export const CreateNotificationSchema = z.object({
  userId: z.string().uuid('Invalid user ID'),
  type: z.string().min(1, 'Type is required'),
  title: z.string().min(1, 'Title is required').max(200, 'Title too long'),
  content: z.string().min(1, 'Content is required'),
  data: z.record(z.string(), z.unknown()).optional().default({}),
});

export const UpdateNotificationPreferencesSchema = z.object({
  emailEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
});

export type CreateConversationDto = z.infer<typeof CreateConversationSchema>;
export type SendMessageDto = z.infer<typeof SendMessageSchema>;
export type MarkMessageReadDto = z.infer<typeof MarkMessageReadSchema>;
export type CreateNotificationDto = z.infer<typeof CreateNotificationSchema>;
export type UpdateNotificationPreferencesDto = z.infer<typeof UpdateNotificationPreferencesSchema>;
