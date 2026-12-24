import type {
  DemoDiscountType,
  DemoProduct,
  DemoUnitCode,
} from '@/features/demo/types';

export const DEMO_UNIT_LABELS: Record<DemoUnitCode, string> = {
  thung: 'Thùng',
  goi: 'Gói',
  cai: 'Cái',
};

export function computeLineAmounts(
  enteredQty: number,
  unitPrice: number,
  discountType: DemoDiscountType,
  discountValue: number,
): { gross: number; discountAmount: number; lineTotal: number } | { error: string } {
  if (!Number.isFinite(enteredQty) || enteredQty <= 0 || !Number.isInteger(enteredQty)) {
    return { error: 'Số lượng phải là số nguyên lớn hơn 0.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    return { error: 'Đơn giá không hợp lệ.' };
  }
  const gross = Math.round(enteredQty * unitPrice);
  let discountAmount = 0;

  if (discountType === 'fixed_vnd') {
    if (!Number.isFinite(discountValue) || discountValue < 0) {
      return { error: 'Số tiền chiết khấu phải >= 0.' };
    }
    discountAmount = Math.round(discountValue);
  } else if (discountType === 'percent') {
    if (!Number.isFinite(discountValue) || discountValue < 0 || discountValue > 100) {
      return { error: 'Phần trăm chiết khấu phải từ 0 đến 100.' };
    }
    discountAmount = Math.round((gross * discountValue) / 100);
  }

  if (discountAmount > gross) {
    return { error: 'Chiết khấu dòng không được vượt quá thành tiền.' };
  }

  return {
    gross,
    discountAmount,
    lineTotal: gross - discountAmount,
  };
}

export function applyWacInflow(
  currentQty: number,
  currentValue: number,
  deltaQty: number,
  inflowValue: number,
): { newQty: number; newValue: number; newWac: number; unitCost: number } {
  const newQty = currentQty + deltaQty;
  const newValue = currentValue + inflowValue;
  const newWac = newQty > 0 ? Math.round((newValue / newQty) * 10000) / 10000 : 0;
  const unitCost = deltaQty > 0 ? Math.round((inflowValue / deltaQty) * 10000) / 10000 : 0;
  return { newQty, newValue, newWac, unitCost };
}

export function applyWacOutflow(
  currentQty: number,
  currentValue: number,
  currentWac: number,
  outQty: number,
): { newQty: number; newValue: number; newWac: number; cogsTotal: number } | { error: string } {
  if (outQty > currentQty) {
    return { error: 'Không đủ tồn kho để xuất số lượng này.' };
  }
  const newQty = currentQty - outQty;
  if (newQty === 0) {
    // Full depletion clamp — eliminates residual rounding drift
    return { newQty: 0, newValue: 0, newWac: 0, cogsTotal: currentValue };
  }
  const cogsTotal = Math.min(currentValue, Math.round(outQty * currentWac));
  const newValue = currentValue - cogsTotal;
  return { newQty, newValue, newWac: currentWac, cogsTotal };
}

export function formatPackagingBreakdown(product: DemoProduct): string {
  const cartonFactor = product.units.thung.factorToBase;
  const packFactor = product.units.goi.factorToBase;
  const cartons = Math.floor(product.stockQty / cartonFactor);
  const remAfterCarton = product.stockQty % cartonFactor;
  const packs = Math.floor(remAfterCarton / packFactor);
  const items = remAfterCarton % packFactor;

  const parts: string[] = [];
  if (cartons > 0) parts.push(`${cartons} thùng`);
  if (packs > 0) parts.push(`${packs} gói`);
  if (items > 0 || parts.length === 0) parts.push(`${items} ${product.baseUnitLabel.toLowerCase()}`);
  return parts.join(' + ');
}
