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
