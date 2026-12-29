import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .email({ error: 'Vui lòng nhập địa chỉ email hợp lệ.' })
    .trim(),
  password: z
    .string({ error: 'Vui lòng nhập mật khẩu.' })
    .min(6, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' }),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.email({ error: 'Vui lòng nhập địa chỉ email hợp lệ.' }).trim(),
});

export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: z
      .string({ error: 'Vui lòng nhập mật khẩu mới.' })
      .min(6, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' })
      .max(72, { error: 'Mật khẩu tối đa 72 ký tự.' }),
    confirmPassword: z.string({ error: 'Vui lòng xác nhận mật khẩu mới.' }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    error: 'Mật khẩu xác nhận không khớp.',
    path: ['confirmPassword'],
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;
