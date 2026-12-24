export type DemoUnitCode = 'thung' | 'goi' | 'cai';
export type DemoDiscountType = 'none' | 'fixed_vnd' | 'percent';
export type DemoPaymentMethod = 'cash' | 'bank_transfer';
export type DemoDocType = 'receive' | 'issue' | 'sale' | 'adjust';

export interface DemoUnitConfig {
  code: DemoUnitCode;
  label: string;
  factorToBase: number;
  sellingPrice: number; // Independent VND price — never auto-derived from base unit
  isPurchaseUnit: boolean;
  isSalesUnit: boolean;
}

export interface DemoProduct {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  baseUnitLabel: string;
  minStockLevel: number;
  stockQty: number; // In base units
  averageUnitCost: number; // WAC per base unit (4 decimals)
  inventoryValue: number; // Source of truth (integer VND)
  units: Record<DemoUnitCode, DemoUnitConfig>;
}

export interface DemoLineSnapshot {
  productId: string;
  productNameSnapshot: string;
  skuCodeSnapshot: string;
  unitCode: DemoUnitCode;
  unitNameSnapshot: string;
  conversionFactorSnapshot: number;
  enteredQty: number;
  baseQty: number;
  unitPriceSnapshot: number;
  discountType: DemoDiscountType;
  discountValue: number;
  discountAmount: number;
  lineTotal: number;
  unitCostSnapshot: number;
  cogsTotalSnapshot: number;
}

export interface DemoTransaction {
  id: string;
  docNumber: string;
  docType: DemoDocType;
  createdAt: string;
  actorName: string;
  paymentMethod?: DemoPaymentMethod;
  note?: string;
  subtotalAmount: number;
  discountTotal: number;
  totalAmount: number;
  cogsTotal: number;
  items: DemoLineSnapshot[];
}

export interface DemoMovement {
  id: string;
  docNumber: string;
  docType: DemoDocType;
  productId: string;
  skuCode: string;
  productName: string;
  unitLabel: string;
  enteredQty: number;
  conversionFactor: number;
  qtyDelta: number; // Signed base units
  valueDelta: number; // Signed VND
  balanceAfter: number;
  createdAt: string;
  note?: string;
}

export interface DemoState {
  version: number;
  products: DemoProduct[];
  transactions: DemoTransaction[];
  movements: DemoMovement[];
  nextDocSeq: number;
}

export interface DemoCartItemInput {
  productId: string;
  unitCode: DemoUnitCode;
  quantity: number;
  discountType: DemoDiscountType;
  discountValue: number;
}

export type DemoActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string };
