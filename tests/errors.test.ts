import { describe, expect, it } from 'vitest';
import { isSessionExpiredError, mapAppError } from '@/lib/errors';

describe('error mapping and session expiry handling', () => {
  it('maps PostgreSQL unique, check, permission, and custom domain errors', () => {
    expect(
      mapAppError({ code: '23505', message: 'duplicate key', details: '', hint: '' }).userMessage,
    ).toContain('đã tồn tại');

    expect(
      mapAppError({ code: '23514', message: 'check constraint', details: '', hint: '' }).userMessage,
    ).toContain('tồn kho');

    expect(
      mapAppError({ code: '42501', message: 'permission denied', details: '', hint: '' }).userMessage,
    ).toContain('không có quyền');

    expect(
      mapAppError({
        code: 'P0001',
        message: 'INSUFFICIENT_STOCK',
        details: '',
        hint: 'Không đủ tồn kho cho mã PVC-21.',
      }).userMessage,
    ).toBe('Không đủ tồn kho cho mã PVC-21.');
  });

  it('detects expired JWT / 401 sessions safely', () => {
    expect(isSessionExpiredError({ status: 401, message: 'Unauthorized' })).toBe(true);
    expect(isSessionExpiredError({ code: 'PGRST301', message: 'JWT expired' })).toBe(true);

    const mapped = mapAppError({ code: 'PGRST301', message: 'JWT expired' });
    expect(mapped.isAuthExpired).toBe(true);
    expect(mapped.code).toBe('SESSION_EXPIRED');
    expect(mapped.userMessage).toContain('hết hạn');
  });
});
