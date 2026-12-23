import { z } from 'zod';

export const RequestVerificationSchema = z.object({
  documentType: z.enum(['id_card', 'passport']),
});

export const VerifyPhoneSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Code must be exactly 6 digits'),
});

export const DecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().optional(),
});

export type RequestVerificationDto = z.infer<typeof RequestVerificationSchema>;
export type VerifyPhoneDto = z.infer<typeof VerifyPhoneSchema>;
export type DecisionDto = z.infer<typeof DecisionSchema>;
