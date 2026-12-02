import { z } from 'zod';

export const Enable2FASchema = z.object({
  password: z.string().min(1, 'Password is required'),
  code: z.string().length(6, 'Code must be 6 digits'),
});

export const Disable2FASchema = z.object({
  password: z.string().min(1, 'Password is required'),
  code: z.string().length(6, 'Code must be 6 digits'),
});

export const Verify2FASchema = z.object({
  code: z.string().length(6, 'Code must be 6 digits'),
});

export type Enable2FADto = z.infer<typeof Enable2FASchema>;
export type Disable2FADto = z.infer<typeof Disable2FASchema>;
export type Verify2FADto = z.infer<typeof Verify2FASchema>;
