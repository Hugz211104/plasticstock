import { createContext } from 'react';
import type {
  DemoAccount,
  DemoActionResult,
  DemoCartItemInput,
  DemoPaymentMethod,
  DemoRole,
  DemoState,
  DemoTransaction,
  DemoUnitCode,
} from '@/features/demo/types';

export interface DemoContextValue {
  state: DemoState;
  activeAccount: DemoAccount;
  setActiveRole: (role: DemoRole) => void;
  resetDemo: () => void;
  updateProductUnit: (
    productId: string,
    unitCode: DemoUnitCode,
    patch: { factorToBase?: number; sellingPrice?: number },
  ) => DemoActionResult;
  createSale: (
    items: readonly DemoCartItemInput[],
    paymentMethod: DemoPaymentMethod,
    note?: string,
  ) => DemoActionResult<DemoTransaction>;
  receiveStock: (
    productId: string,
    cartons: number,
    cartonCost: number,
    note?: string,
  ) => DemoActionResult<DemoTransaction>;
  issueStock: (
    productId: string,
    unitCode: DemoUnitCode,
    quantity: number,
    note?: string,
  ) => DemoActionResult<DemoTransaction>;
  adjustStock: (
    productId: string,
    qtyDelta: number,
    reason: string,
    unitCostIfZero?: number,
  ) => DemoActionResult<DemoTransaction>;
}

export const DemoContext = createContext<DemoContextValue | null>(null);
