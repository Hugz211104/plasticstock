import { describe, expect, it } from 'vitest';
import { isSessionExpiredError, mapAppError } from '@/lib/errors';

describe('error mapping and session expiry handling', () => {
  it('maps PostgreSQL SQLSTATE codes to safe Vietnamese messages', () => {
    expect(
      mapAppError({ code: '23505', message: 'duplicate key value violates unique constraint', details: '', hint: '' }).userMessage,
    ).toContain('đã tồn tại');

    expect(
      mapAppError({ code: '23514', message: 'new row violates check constraint', details: '', hint: '' }).userMessage,
    ).toContain('tồn kho');

    expect(
      mapAppError({ code: '42501', message: 'permission denied for table inventory_balances', details: '', hint: '' }).userMessage,
    ).toContain('không có quyền');

    expect(
      mapAppError({ code: 'P0002', message: 'no rows found in relation', details: '', hint: '' }).userMessage,
    ).toContain('Không tìm thấy');

    expect(
      mapAppError({ code: '40001', message: 'could not serialize access due to concurrent update', details: '', hint: '' }).userMessage,
    ).toContain('đồng thời');

    expect(
      mapAppError({ code: 'P0001', message: 'SOME_UNEXPECTED_SQL_ERROR', details: '', hint: 'SELECT * FROM secret' }).userMessage,
    ).toBe('Yêu cầu vi phạm quy tắc nghiệp vụ kho.');
  });

  it('recognizes V2 domain error tokens and returns safe Vietnamese messages', () => {
    const conflict = mapAppError({
      code: '23505',
      message: 'IDEMPOTENCY_KEY_CONFLICT',
      details: '',
      hint: 'Khóa idempotency đã được sử dụng cho yêu cầu khác.',
    });
    expect(conflict.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    expect(conflict.userMessage).toContain('Khóa idempotency');

    const drift = mapAppError({
      code: 'P0001',
      message: 'PAYMENT_BALANCE_DRIFT',
      details: '',
      hint: '',
    });
    expect(drift.code).toBe('PAYMENT_BALANCE_DRIFT');
    expect(drift.userMessage).toContain('sai lệch');

    const stock = mapAppError({
      code: 'P0001',
      message: 'INSUFFICIENT_STOCK',
      details: '',
      hint: 'Không đủ tồn kho cho mã PVC-21.',
    });
    expect(stock.code).toBe('INSUFFICIENT_STOCK');
    expect(stock.userMessage).toBe('Không đủ tồn kho cho mã PVC-21.');

    const credit = mapAppError({
      code: '23514',
      message: 'CREDIT_CUSTOMER_REQUIRED',
      details: '',
      hint: '',
    });
    expect(credit.code).toBe('CREDIT_CUSTOMER_REQUIRED');
    expect(credit.userMessage).toContain('khách hàng');

    const refund = mapAppError({
      code: '23505',
      message: 'DUPLICATE_REFUND',
      details: '',
      hint: '',
    });
    expect(refund.code).toBe('DUPLICATE_REFUND');
    expect(refund.userMessage).toContain('đã được hoàn');

    const adjCost = mapAppError({
      code: '23514',
      message: 'ADJUST_COST_REQUIRED',
      details: '',
      hint: '',
    });
    expect(adjCost.code).toBe('ADJUST_COST_REQUIRED');
    expect(adjCost.userMessage).toContain('đơn giá vốn');

    const notFound = mapAppError({
      code: 'P0002',
      message: 'DOCUMENT_NOT_FOUND',
      details: '',
      hint: '',
    });
    expect(notFound.code).toBe('DOCUMENT_NOT_FOUND');
    expect(notFound.userMessage).toContain('Không tìm thấy chứng từ');
  });

  it('never exposes raw SQL messages or unsafe hints', () => {
    const rawSql = 'ERROR: relation "public.stock_documents" violates constraint "chk_secret"';
    const mapped = mapAppError({
      code: 'XX000',
      message: rawSql,
      details: 'Key (id)=(123)',
      hint: 'SELECT * FROM public.payments',
    });
    expect(mapped.code).toBe('XX000');
    expect(mapped.userMessage).not.toContain('relation');
    expect(mapped.userMessage).not.toContain('stock_documents');
    expect(mapped.userMessage).not.toContain('SELECT');

    const unsafeHint = mapAppError({
      code: 'P0001',
      message: 'INSUFFICIENT_STOCK',
      details: '',
      hint: 'UPDATE inventory_balances SET quantity_on_hand = 0',
    });
    expect(unsafeHint.userMessage).toBe('Không đủ tồn kho để hoàn tất giao dịch.');
  });

  it('falls back cleanly for unknown errors', () => {
    const mapped = mapAppError(new Error('unexpected runtime failure'));
    expect(mapped.code).toBe('UNKNOWN_ERROR');
    expect(mapped.isAuthExpired).toBe(false);
    expect(mapped.userMessage).toContain('lỗi ngoài ý muốn');
    expect(mapped.userMessage).not.toContain('unexpected runtime failure');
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
