import { z } from 'zod';

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must not exceed 128 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(
    /[^A-Za-z0-9]/,
    'Password must contain at least one special character'
  );

export const loginSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email is required'),
    password: z
      .string()
      .min(1, 'Password is required')
      .max(128, 'Password must not exceed 128 characters'),
  }),
};

export const refreshSchema = {
  body: z
    .object({
      refreshToken: z.string().min(1, 'Refresh token cannot be empty').optional(),
    })
    .optional()
    .default({}),
};

export const logoutSchema = {
  body: z
    .object({
      refreshToken: z.string().min(1, 'Refresh token cannot be empty').optional(),
    })
    .optional()
    .default({}),
};

export const forgotPasswordSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email is required'),
  }),
};

export const resetPasswordSchema = {
  body: z.object({
    token: z.string().trim().min(1, 'Reset token is required'),
    newPassword: strongPasswordSchema,
  }),
};
