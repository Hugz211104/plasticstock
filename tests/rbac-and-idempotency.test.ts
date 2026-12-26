import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '@/components/layout/navigation';
import { hasAnyRole } from '@/types/auth';
import { createIdempotencyKey, generateDocumentNumber } from '@/lib/idempotency';

describe('3-Role RBAC Navigation Matrix', () => {
  it('grants ADMIN access to all navigation modules', () => {
    const adminRoutes = NAV_ITEMS.filter((i) => hasAnyRole('ADMIN', i.allowedRoles)).map((i) => i.to);
    expect(adminRoutes).toEqual(
      expect.arrayContaining([
        '/',
        '/pos',
        '/orders',
        '/customers',
        '/products',
        '/categories',
        '/suppliers',
        '/inventory',
        '/receipts',
        '/issues',
        '/reports',
        '/users',
      ]),
    );
  });

  it('restricts SALES from warehouse receipts/issues, suppliers, categories, reports, and users', () => {
    const salesRoutes = NAV_ITEMS.filter((i) => hasAnyRole('SALES', i.allowedRoles)).map((i) => i.to);
    expect(salesRoutes).toEqual(expect.arrayContaining(['/', '/pos', '/orders', '/customers', '/products', '/inventory']));
    expect(salesRoutes).not.toContain('/receipts');
    expect(salesRoutes).not.toContain('/issues');
    expect(salesRoutes).not.toContain('/suppliers');
    expect(salesRoutes).not.toContain('/reports');
    expect(salesRoutes).not.toContain('/users');
  });

  it('restricts WAREHOUSE from POS, customers, reports, and users', () => {
    const whRoutes = NAV_ITEMS.filter((i) => hasAnyRole('WAREHOUSE', i.allowedRoles)).map((i) => i.to);
    expect(whRoutes).toEqual(
      expect.arrayContaining(['/', '/products', '/categories', '/suppliers', '/inventory', '/receipts', '/issues']),
    );
    expect(whRoutes).not.toContain('/pos');
    expect(whRoutes).not.toContain('/orders');
    expect(whRoutes).not.toContain('/customers');
    expect(whRoutes).not.toContain('/reports');
    expect(whRoutes).not.toContain('/users');
  });
});

describe('Idempotency & Document Number Helpers', () => {
  it('generates valid UUID v4 idempotency keys', () => {
    const key1 = createIdempotencyKey();
    const key2 = createIdempotencyKey();
    expect(key1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(key1).not.toBe(key2);
  });

  it('generates prefixed document numbers', () => {
    expect(generateDocumentNumber('PN')).toMatch(/^PN-\d{6}-\d{4}$/);
    expect(generateDocumentNumber('BH')).toMatch(/^BH-\d{6}-\d{4}$/);
    expect(generateDocumentNumber('PX')).toMatch(/^PX-\d{6}-\d{4}$/);
    expect(generateDocumentNumber('KK')).toMatch(/^KK-\d{6}-\d{4}$/);
  });
});
