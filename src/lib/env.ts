import { z } from 'zod';

const envSchema = z.object({
  VITE_SUPABASE_URL: z
    .url({ error: 'VITE_SUPABASE_URL phải là một URL hợp lệ (ví dụ: https://xxx.supabase.co).' })
    .refine((value) => value.startsWith('https://') || value.startsWith('http://127.0.0.1') || value.startsWith('http://localhost'), {
      error: 'VITE_SUPABASE_URL chỉ chấp nhận HTTPS hoặc localhost cho phát triển nội bộ.',
    }),
  VITE_SUPABASE_ANON_KEY: z
    .string({ error: 'Thiếu VITE_SUPABASE_ANON_KEY.' })
    .trim()
    .min(20, { error: 'VITE_SUPABASE_ANON_KEY không hợp lệ hoặc quá ngắn.' })
    .refine((value) => !value.toLowerCase().includes('service_role') && !value.startsWith('sb_secret_'), {
      error: 'Không được sử dụng khóa service_role hoặc secret key trong biến môi trường frontend.',
    }),
});

export type AppEnv = z.infer<typeof envSchema>;

export type EnvValidationResult =
  | { ok: true; env: AppEnv }
  | { ok: false; issues: string[] };

export function validateEnv(raw: Record<string, unknown>): EnvValidationResult {
  const parsed = envSchema.safeParse({
    VITE_SUPABASE_URL: raw.VITE_SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: raw.VITE_SUPABASE_ANON_KEY,
  });

  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => issue.message),
    };
  }

  return { ok: true, env: parsed.data };
}

export const envResult: EnvValidationResult = validateEnv(
  import.meta.env as unknown as Record<string, unknown>,
);

/**
 * Demo mode is enabled in local DEV or when explicitly opted in via VITE_ENABLE_DEMO=true
 * (e.g., staging/preview demonstrations before connecting real Supabase).
 * Remove VITE_ENABLE_DEMO before real production launch.
 */
export const isDemoEnabled: boolean =
  import.meta.env.VITE_ENABLE_DEMO === 'false'
    ? false
    : import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO === 'true';
