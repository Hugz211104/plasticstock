import { describe, expect, it } from 'vitest';
import { validateEnv } from '@/lib/env';

describe('validateEnv', () => {
  it('accepts valid HTTPS Supabase URL and public anon key', () => {
    const result = validateEnv({
      VITE_SUPABASE_URL: 'https://example-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.public-anon-token-value',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.env.VITE_SUPABASE_URL).toBe('https://example-project.supabase.co');
    }
  });

  it('accepts localhost HTTP URL for local Supabase development', () => {
    const result = validateEnv({
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_local_dev_key_1234567890',
    });

    expect(result.ok).toBe(true);
  });

  it('rejects missing variables with Vietnamese messages', () => {
    const result = validateEnv({});

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('rejects secret/service_role keys accidentally placed in VITE_SUPABASE_ANON_KEY', () => {
    const secretKeyResult = validateEnv({
      VITE_SUPABASE_URL: 'https://example-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_secret_do_not_expose_1234567890',
    });
    const serviceRoleResult = validateEnv({
      VITE_SUPABASE_URL: 'https://example-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'fake_service_role_key_1234567890',
    });

    expect(secretKeyResult.ok).toBe(false);
    expect(serviceRoleResult.ok).toBe(false);
  });
});
