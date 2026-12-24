import { describe, expect, it } from 'vitest';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';

describe('Vietnamese formatting helpers', () => {
  it('formats quantities and VND using vi-VN locale', () => {
    expect(formatQty(1250.5)).toBe('1.250,5');
    expect(formatVnd(150000)).toContain('150.000');
  });

  it('formats ISO timestamps in Asia/Ho_Chi_Minh timezone', () => {
    // 2026-01-15T00:30:00Z -> 07:30 on 15/1/2026 in UTC+7
    const formatted = formatDateTime('2026-01-15T00:30:00.000Z');
    expect(formatted).toContain('07:30');
    expect(formatted).toContain('15');
  });
});
