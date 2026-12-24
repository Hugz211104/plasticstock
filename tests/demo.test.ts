import { describe, expect, it } from 'vitest';
import { DEMO_CATEGORIES, createInitialDemoState } from '@/features/demo/seedData';
import { DEMO_ACCOUNTS } from '@/features/demo/types';
import { ROLE_LABELS, hasAnyRole } from '@/types/auth';
import {
  applyWacInflow,
  applyWacOutflow,
  computeLineAmounts,
  formatPackagingBreakdown,
} from '@/features/demo/demoMath';

describe('demo seed data and domain invariants', () => {
  it('generates exactly 50 unique Vietnamese plastic SKUs across all 7 categories', () => {
    const state = createInitialDemoState();
    expect(state.products).toHaveLength(50);

    const skuSet = new Set(state.products.map((p) => p.skuCode));
    expect(skuSet.size).toBe(50);

    const catSet = new Set(state.products.map((p) => p.category));
    for (const cat of DEMO_CATEGORIES) {
      expect(catSet.has(cat)).toBe(true);
    }

    // Verify independent packaging prices (carton != item * factor)
    const hn001 = state.products.find((p) => p.skuCode === 'HN-001');
    expect(hn001).toBeDefined();
    expect(hn001!.units.thung.factorToBase).toBe(100);
    expect(hn001!.units.goi.factorToBase).toBe(10);
    expect(hn001!.units.thung.sellingPrice).toBe(500_000);
    expect(hn001!.units.goi.sellingPrice).toBe(55_000);
    expect(hn001!.units.cai.sellingPrice).toBe(6_000);
    expect(hn001!.units.thung.sellingPrice).not.toBe(
      hn001!.units.cai.sellingPrice * hn001!.units.thung.factorToBase,
    );
  });

  it('computes line-level fixed VND and percent discounts cleanly', () => {
    expect(computeLineAmounts(2, 55_000, 'fixed_vnd', 5_000)).toEqual({
      gross: 110_000,
      discountAmount: 5_000,
      lineTotal: 105_000,
    });
    expect(computeLineAmounts(1, 500_000, 'percent', 10)).toEqual({
      gross: 500_000,
      discountAmount: 50_000,
      lineTotal: 450_000,
    });
    expect('error' in computeLineAmounts(1, 50_000, 'fixed_vnd', 60_000)).toBe(true);
    expect('error' in computeLineAmounts(1.5, 50_000, 'none', 0)).toBe(true);
  });

  it('applies WAC inflow/outflow, prevents negative stock, and clamps zero stock', () => {
    const r1 = applyWacInflow(100, 400_000, 100, 600_000);
    expect(r1.newQty).toBe(200);
    expect(r1.newValue).toBe(1_000_000);
    expect(r1.newWac).toBe(5_000);

    const s1 = applyWacOutflow(r1.newQty, r1.newValue, r1.newWac, 50);
    expect('error' in s1).toBe(false);
    if (!('error' in s1)) {
      expect(s1.cogsTotal).toBe(250_000);
      expect(s1.newValue).toBe(750_000);
    }

    // Negative stock blocked
    expect('error' in applyWacOutflow(10, 50_000, 5_000, 11)).toBe(true);

    // Zero-stock clamp absorbs fractional rounding residual
    const z1 = applyWacOutflow(1, 33_334, 33_333.3333, 1);
    expect('error' in z1).toBe(false);
    if (!('error' in z1)) {
      expect(z1.newQty).toBe(0);
      expect(z1.newValue).toBe(0);
      expect(z1.newWac).toBe(0);
      expect(z1.cogsTotal).toBe(33_334);
    }
  });

  it('formats packaging breakdown from base units accurately', () => {
    const state = createInitialDemoState();
    const hn001 = state.products.find((p) => p.skuCode === 'HN-001')!;
    // 240 base units with carton=100, pack=10 -> "2 thùng + 4 gói"
    expect(formatPackagingBreakdown(hn001)).toBe('2 thùng + 4 gói');
  });

  it('defines 3 distinct demo and auth roles (ADMIN, SALES, WAREHOUSE)', () => {
    expect(DEMO_ACCOUNTS.map((a) => a.role)).toEqual(['ADMIN', 'SALES', 'WAREHOUSE']);
    expect(ROLE_LABELS.ADMIN).toBe('Quản trị viên');
    expect(ROLE_LABELS.SALES).toBe('Nhân viên bán hàng');
    expect(ROLE_LABELS.WAREHOUSE).toBe('Nhân viên kho');
    expect(hasAnyRole('SALES', ['ADMIN', 'SALES'])).toBe(true);
    expect(hasAnyRole('SALES', ['ADMIN', 'WAREHOUSE'])).toBe(false);
  });
});
