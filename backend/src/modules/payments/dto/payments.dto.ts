import { z } from 'zod';

export const CreateEscrowSchema = z.object({
  missionId: z.string().uuid('Invalid mission ID'),
  amount: z.number().int().positive('Amount must be positive'),
});

export const ReleaseEscrowSchema = z.object({
  missionId: z.string().uuid('Invalid mission ID'),
});

export const RefundEscrowSchema = z.object({
  missionId: z.string().uuid('Invalid mission ID'),
  reason: z.string().min(1, 'Reason is required').max(1000, 'Reason too long'),
});

export const RequestWithdrawalSchema = z.object({
  amount: z.number().int().positive('Amount must be positive'),
  provider: z.enum(['MTN_MOMO', 'ORANGE_MONEY', 'MOOV_MONEY']),
  phoneNumber: z.string().min(8, 'Phone number is required').max(20, 'Phone number too long'),
});

export const GenerateInvoiceSchema = z.object({
  missionId: z.string().uuid('Invalid mission ID'),
});

export type CreateEscrowDto = z.infer<typeof CreateEscrowSchema>;
export type ReleaseEscrowDto = z.infer<typeof ReleaseEscrowSchema>;
export type RefundEscrowDto = z.infer<typeof RefundEscrowSchema>;
export type RequestWithdrawalDto = z.infer<typeof RequestWithdrawalSchema>;
export type GenerateInvoiceDto = z.infer<typeof GenerateInvoiceSchema>;
