import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createInitialDemoState } from '@/features/demo/seedData';
import {
  DEMO_UNIT_LABELS,
  applyWacInflow,
  applyWacOutflow,
  computeLineAmounts,
} from '@/features/demo/demoMath';
import { DemoContext, type DemoContextValue } from '@/features/demo/demoContext';
import {
  DEMO_ACCOUNTS,
  type DemoAccount,
  type DemoActionResult,
  type DemoCartItemInput,
  type DemoLineSnapshot,
  type DemoMovement,
  type DemoPaymentMethod,
  type DemoRole,
  type DemoState,
  type DemoTransaction,
  type DemoUnitCode,
} from '@/features/demo/types';

// Completely isolated local storage namespace — never touches Supabase state
const DEMO_STORAGE_KEY = 'plastistock_demo_v1';

function isValidDemoRole(value: unknown): value is DemoRole {
  return value === 'ADMIN' || value === 'SALES' || value === 'WAREHOUSE';
}

function readInitialRoleFromQuery(): DemoRole | null {
  try {
    const param = new URLSearchParams(window.location.search).get('role')?.toUpperCase();
    return isValidDemoRole(param) ? param : null;
  } catch {
    return null;
  }
}

function loadDemoState(): DemoState {
  const queryRole = readInitialRoleFromQuery();
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) {
      const fresh = createInitialDemoState();
      return queryRole ? { ...fresh, activeRole: queryRole } : fresh;
    }
    const parsed = JSON.parse(raw) as Partial<DemoState>;
    if (
      (parsed.version !== 1 && parsed.version !== 2) ||
      !Array.isArray(parsed.products) ||
      !Array.isArray(parsed.transactions) ||
      !Array.isArray(parsed.movements)
    ) {
      const fresh = createInitialDemoState();
      return queryRole ? { ...fresh, activeRole: queryRole } : fresh;
    }
    const activeRole: DemoRole =
      queryRole ?? (isValidDemoRole(parsed.activeRole) ? parsed.activeRole : 'ADMIN');
    return {
      ...(parsed as DemoState),
      version: 2,
      activeRole,
    };
  } catch {
    const fresh = createInitialDemoState();
    return queryRole ? { ...fresh, activeRole: queryRole } : fresh;
  }
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(loadDemoState);

  useEffect(() => {
    try {
      window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors in constrained browser environments
    }
  }, [state]);

  const activeAccount: DemoAccount =
    DEMO_ACCOUNTS.find((a) => a.role === state.activeRole) ?? DEMO_ACCOUNTS[0]!;

  const setActiveRole = useCallback((role: DemoRole) => {
    setState((prev) => ({ ...prev, activeRole: role }));
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = createInitialDemoState();
    setState((prev) => ({ ...fresh, activeRole: prev.activeRole }));
    try {
      window.localStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const updateProductUnit = useCallback(
    (
      productId: string,
      unitCode: DemoUnitCode,
      patch: { factorToBase?: number; sellingPrice?: number },
    ): DemoActionResult => {
      if (state.activeRole === 'SALES') {
        return { ok: false, error: 'Nhân viên bán hàng không có quyền chỉnh sửa giá bán hoặc quy đổi.' };
      }
      if (state.activeRole === 'WAREHOUSE' && patch.sellingPrice !== undefined) {
        return { ok: false, error: 'Nhân viên kho chỉ được sửa hệ số quy đổi, không được sửa giá bán.' };
      }
      if (patch.factorToBase !== undefined) {
        if (unitCode === 'cai' && patch.factorToBase !== 1) {
          return { ok: false, error: 'Đơn vị cơ bản (Cái) phải có hệ số quy đổi bằng 1.' };
        }
        if (!Number.isInteger(patch.factorToBase) || patch.factorToBase <= 0) {
          return { ok: false, error: 'Hệ số quy đổi phải là số nguyên lớn hơn 0.' };
        }
      }
      if (patch.sellingPrice !== undefined && (!Number.isFinite(patch.sellingPrice) || patch.sellingPrice < 0)) {
        return { ok: false, error: 'Giá bán không hợp lệ.' };
      }

      setState((prev) => ({
        ...prev,
        products: prev.products.map((product) => {
          if (product.id !== productId) return product;
          const currentUnit = product.units[unitCode];
          return {
            ...product,
            units: {
              ...product.units,
              [unitCode]: {
                ...currentUnit,
                factorToBase: patch.factorToBase ?? currentUnit.factorToBase,
                sellingPrice:
                  patch.sellingPrice !== undefined ? Math.round(patch.sellingPrice) : currentUnit.sellingPrice,
              },
            },
          };
        }),
      }));
      return { ok: true, data: undefined };
    },
    [state.activeRole],
  );

  const createSale = useCallback(
    (
      items: readonly DemoCartItemInput[],
      paymentMethod: DemoPaymentMethod,
      note?: string,
    ): DemoActionResult<DemoTransaction> => {
      if (state.activeRole === 'WAREHOUSE') {
        return { ok: false, error: 'Nhân viên kho không có quyền tạo hóa đơn bán hàng (POS).' };
      }
      if (items.length === 0) {
        return { ok: false, error: 'Giỏ hàng đang trống.' };
      }

      const nextProducts = state.products.map((p) => ({ ...p }));
      const lineSnapshots: DemoLineSnapshot[] = [];
      const newMovements: DemoMovement[] = [];
      const nowIso = new Date().toISOString();
      const docNumber = `DEMO-BH-${String(state.nextDocSeq).padStart(4, '0')}`;
      let subtotalAmount = 0;
      let discountTotal = 0;
      let totalAmount = 0;
      let cogsTotal = 0;

      for (const cartItem of items) {
        const productIdx = nextProducts.findIndex((p) => p.id === cartItem.productId);
        const product = nextProducts[productIdx];
        if (!product) {
          return { ok: false, error: 'Không tìm thấy sản phẩm trong dữ liệu demo.' };
        }

        const unit = product.units[cartItem.unitCode];
        const calc = computeLineAmounts(
          cartItem.quantity,
          unit.sellingPrice,
          cartItem.discountType,
          cartItem.discountValue,
        );
        if ('error' in calc) return { ok: false, error: calc.error };

        const baseQty = cartItem.quantity * unit.factorToBase;
        const wacRes = applyWacOutflow(
          product.stockQty,
          product.inventoryValue,
          product.averageUnitCost,
          baseQty,
        );
        if ('error' in wacRes) {
          return { ok: false, error: `${product.skuCode}: ${wacRes.error}` };
        }

        const unitCostSnap = product.averageUnitCost;
        nextProducts[productIdx] = {
          ...product,
          stockQty: wacRes.newQty,
          inventoryValue: wacRes.newValue,
          averageUnitCost: wacRes.newWac,
        };

        subtotalAmount += calc.gross;
        discountTotal += calc.discountAmount;
        totalAmount += calc.lineTotal;
        cogsTotal += wacRes.cogsTotal;

        lineSnapshots.push({
          productId: product.id,
          productNameSnapshot: product.name,
          skuCodeSnapshot: product.skuCode,
          unitCode: cartItem.unitCode,
          unitNameSnapshot: DEMO_UNIT_LABELS[cartItem.unitCode],
          conversionFactorSnapshot: unit.factorToBase,
          enteredQty: cartItem.quantity,
          baseQty,
          unitPriceSnapshot: unit.sellingPrice,
          discountType: cartItem.discountType,
          discountValue: cartItem.discountValue,
          discountAmount: calc.discountAmount,
          lineTotal: calc.lineTotal,
          unitCostSnapshot: unitCostSnap,
          cogsTotalSnapshot: wacRes.cogsTotal,
        });

        newMovements.push({
          id: `demo-mv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          docNumber,
          docType: 'sale',
          productId: product.id,
          skuCode: product.skuCode,
          productName: product.name,
          unitLabel: DEMO_UNIT_LABELS[cartItem.unitCode],
          enteredQty: cartItem.quantity,
          conversionFactor: unit.factorToBase,
          qtyDelta: -baseQty,
          valueDelta: -wacRes.cogsTotal,
          balanceAfter: wacRes.newQty,
          createdAt: nowIso,
          note: note?.trim() || undefined,
        });
      }

      const tx: DemoTransaction = {
        id: `demo-tx-${Date.now()}`,
        docNumber,
        docType: 'sale',
        createdAt: nowIso,
        actorName: activeAccount.name,
        paymentMethod,
        note: note?.trim() || undefined,
        subtotalAmount,
        discountTotal,
        totalAmount,
        cogsTotal,
        items: lineSnapshots,
      };

      setState((prev) => ({
        ...prev,
        products: nextProducts,
        transactions: [tx, ...prev.transactions],
        movements: [...newMovements, ...prev.movements],
        nextDocSeq: prev.nextDocSeq + 1,
      }));

      return { ok: true, data: tx };
    },
    [state, activeAccount.name],
  );

  const receiveStock = useCallback(
    (
      productId: string,
      cartons: number,
      cartonCost: number,
      note?: string,
    ): DemoActionResult<DemoTransaction> => {
      if (state.activeRole === 'SALES') {
        return { ok: false, error: 'Nhân viên bán hàng không có quyền nhập kho.' };
      }
      if (!Number.isInteger(cartons) || cartons <= 0) {
        return { ok: false, error: 'Số thùng nhập phải là số nguyên lớn hơn 0.' };
      }
      if (!Number.isFinite(cartonCost) || cartonCost <= 0) {
        return { ok: false, error: 'Giá nhập mỗi thùng phải lớn hơn 0.' };
      }

      const product = state.products.find((p) => p.id === productId);
      if (!product) return { ok: false, error: 'Không tìm thấy sản phẩm.' };

      const factor = product.units.thung.factorToBase;
      const baseQty = cartons * factor;
      const inflowValue = Math.round(cartons * cartonCost);
      const wacRes = applyWacInflow(product.stockQty, product.inventoryValue, baseQty, inflowValue);
      const nowIso = new Date().toISOString();
      const docNumber = `DEMO-PN-${String(state.nextDocSeq).padStart(4, '0')}`;

      const tx: DemoTransaction = {
        id: `demo-tx-${Date.now()}`,
        docNumber,
        docType: 'receive',
        createdAt: nowIso,
        actorName: activeAccount.name,
        note: note?.trim() || undefined,
        subtotalAmount: inflowValue,
        discountTotal: 0,
        totalAmount: inflowValue,
        cogsTotal: 0,
        items: [
          {
            productId: product.id,
            productNameSnapshot: product.name,
            skuCodeSnapshot: product.skuCode,
            unitCode: 'thung',
            unitNameSnapshot: 'Thùng',
            conversionFactorSnapshot: factor,
            enteredQty: cartons,
            baseQty,
            unitPriceSnapshot: Math.round(cartonCost),
            discountType: 'none',
            discountValue: 0,
            discountAmount: 0,
            lineTotal: inflowValue,
            unitCostSnapshot: wacRes.unitCost,
            cogsTotalSnapshot: 0,
          },
        ],
      };

      const movement: DemoMovement = {
        id: `demo-mv-${Date.now()}`,
        docNumber,
        docType: 'receive',
        productId: product.id,
        skuCode: product.skuCode,
        productName: product.name,
        unitLabel: 'Thùng',
        enteredQty: cartons,
        conversionFactor: factor,
        qtyDelta: baseQty,
        valueDelta: inflowValue,
        balanceAfter: wacRes.newQty,
        createdAt: nowIso,
        note: note?.trim() || undefined,
      };

      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId
            ? { ...p, stockQty: wacRes.newQty, inventoryValue: wacRes.newValue, averageUnitCost: wacRes.newWac }
            : p,
        ),
        transactions: [tx, ...prev.transactions],
        movements: [movement, ...prev.movements],
        nextDocSeq: prev.nextDocSeq + 1,
      }));

      return { ok: true, data: tx };
    },
    [state, activeAccount.name],
  );

  const issueStock = useCallback(
    (
      productId: string,
      unitCode: DemoUnitCode,
      quantity: number,
      note?: string,
    ): DemoActionResult<DemoTransaction> => {
      if (state.activeRole === 'SALES') {
        return { ok: false, error: 'Nhân viên bán hàng không có quyền xuất kho thủ công (hãy dùng màn hình POS).' };
      }
      if (!Number.isInteger(quantity) || quantity <= 0) {
        return { ok: false, error: 'Số lượng xuất phải là số nguyên lớn hơn 0.' };
      }

      const product = state.products.find((p) => p.id === productId);
      if (!product) return { ok: false, error: 'Không tìm thấy sản phẩm.' };

      const unit = product.units[unitCode];
      const baseQty = quantity * unit.factorToBase;
      const wacRes = applyWacOutflow(
        product.stockQty,
        product.inventoryValue,
        product.averageUnitCost,
        baseQty,
      );
      if ('error' in wacRes) return { ok: false, error: wacRes.error };

      const nowIso = new Date().toISOString();
      const docNumber = `DEMO-PX-${String(state.nextDocSeq).padStart(4, '0')}`;

      const tx: DemoTransaction = {
        id: `demo-tx-${Date.now()}`,
        docNumber,
        docType: 'issue',
        createdAt: nowIso,
        actorName: activeAccount.name,
        note: note?.trim() || undefined,
        subtotalAmount: wacRes.cogsTotal,
        discountTotal: 0,
        totalAmount: wacRes.cogsTotal,
        cogsTotal: wacRes.cogsTotal,
        items: [
          {
            productId: product.id,
            productNameSnapshot: product.name,
            skuCodeSnapshot: product.skuCode,
            unitCode,
            unitNameSnapshot: DEMO_UNIT_LABELS[unitCode],
            conversionFactorSnapshot: unit.factorToBase,
            enteredQty: quantity,
            baseQty,
            unitPriceSnapshot: 0,
            discountType: 'none',
            discountValue: 0,
            discountAmount: 0,
            lineTotal: 0,
            unitCostSnapshot: product.averageUnitCost,
            cogsTotalSnapshot: wacRes.cogsTotal,
          },
        ],
      };

      const movement: DemoMovement = {
        id: `demo-mv-${Date.now()}`,
        docNumber,
        docType: 'issue',
        productId: product.id,
        skuCode: product.skuCode,
        productName: product.name,
        unitLabel: DEMO_UNIT_LABELS[unitCode],
        enteredQty: quantity,
        conversionFactor: unit.factorToBase,
        qtyDelta: -baseQty,
        valueDelta: -wacRes.cogsTotal,
        balanceAfter: wacRes.newQty,
        createdAt: nowIso,
        note: note?.trim() || undefined,
      };

      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId
            ? { ...p, stockQty: wacRes.newQty, inventoryValue: wacRes.newValue, averageUnitCost: wacRes.newWac }
            : p,
        ),
        transactions: [tx, ...prev.transactions],
        movements: [movement, ...prev.movements],
        nextDocSeq: prev.nextDocSeq + 1,
      }));

      return { ok: true, data: tx };
    },
    [state, activeAccount.name],
  );

  const adjustStock = useCallback(
    (
      productId: string,
      qtyDelta: number,
      reason: string,
      unitCostIfZero?: number,
    ): DemoActionResult<DemoTransaction> => {
      if (state.activeRole === 'SALES') {
        return { ok: false, error: 'Nhân viên bán hàng không có quyền điều chỉnh kiểm kê kho.' };
      }
      if (!Number.isInteger(qtyDelta) || qtyDelta === 0) {
        return { ok: false, error: 'Chênh lệch kiểm kê phải là số nguyên khác 0.' };
      }
      if (!reason.trim()) {
        return { ok: false, error: 'Bắt buộc nhập lý do điều chỉnh kiểm kê.' };
      }

      const product = state.products.find((p) => p.id === productId);
      if (!product) return { ok: false, error: 'Không tìm thấy sản phẩm.' };

      let newQty: number;
      let newValue: number;
      let newWac: number;
      let valueDelta: number;
      let unitCostSnap: number;

      if (qtyDelta > 0) {
        if (product.stockQty === 0) {
          if (!unitCostIfZero || unitCostIfZero <= 0) {
            return { ok: false, error: 'Tồn kho đang bằng 0 — vui lòng nhập đơn giá vốn để điều chỉnh tăng.' };
          }
          const inflow = Math.round(qtyDelta * unitCostIfZero);
          const res = applyWacInflow(0, 0, qtyDelta, inflow);
          newQty = res.newQty;
          newValue = res.newValue;
          newWac = res.newWac;
          valueDelta = inflow;
          unitCostSnap = res.unitCost;
        } else {
          const inflow = Math.round(qtyDelta * product.averageUnitCost);
          const res = applyWacInflow(product.stockQty, product.inventoryValue, qtyDelta, inflow);
          newQty = res.newQty;
          newValue = res.newValue;
          newWac = res.newWac;
          valueDelta = inflow;
          unitCostSnap = product.averageUnitCost;
        }
      } else {
        const res = applyWacOutflow(
          product.stockQty,
          product.inventoryValue,
          product.averageUnitCost,
          Math.abs(qtyDelta),
        );
        if ('error' in res) return { ok: false, error: res.error };
        newQty = res.newQty;
        newValue = res.newValue;
        newWac = res.newWac;
        valueDelta = -res.cogsTotal;
        unitCostSnap = product.averageUnitCost;
      }

      const nowIso = new Date().toISOString();
      const docNumber = `DEMO-DC-${String(state.nextDocSeq).padStart(4, '0')}`;

      const tx: DemoTransaction = {
        id: `demo-tx-${Date.now()}`,
        docNumber,
        docType: 'adjust',
        createdAt: nowIso,
        actorName: activeAccount.name,
        note: reason.trim(),
        subtotalAmount: Math.abs(valueDelta),
        discountTotal: 0,
        totalAmount: Math.abs(valueDelta),
        cogsTotal: qtyDelta < 0 ? Math.abs(valueDelta) : 0,
        items: [
          {
            productId: product.id,
            productNameSnapshot: product.name,
            skuCodeSnapshot: product.skuCode,
            unitCode: 'cai',
            unitNameSnapshot: 'Cái',
            conversionFactorSnapshot: 1,
            enteredQty: qtyDelta,
            baseQty: Math.abs(qtyDelta),
            unitPriceSnapshot: 0,
            discountType: 'none',
            discountValue: 0,
            discountAmount: 0,
            lineTotal: 0,
            unitCostSnapshot: unitCostSnap,
            cogsTotalSnapshot: qtyDelta < 0 ? Math.abs(valueDelta) : 0,
          },
        ],
      };

      const movement: DemoMovement = {
        id: `demo-mv-${Date.now()}`,
        docNumber,
        docType: 'adjust',
        productId: product.id,
        skuCode: product.skuCode,
        productName: product.name,
        unitLabel: 'Cái',
        enteredQty: qtyDelta,
        conversionFactor: 1,
        qtyDelta,
        valueDelta,
        balanceAfter: newQty,
        createdAt: nowIso,
        note: reason.trim(),
      };

      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId
            ? { ...p, stockQty: newQty, inventoryValue: newValue, averageUnitCost: newWac }
            : p,
        ),
        transactions: [tx, ...prev.transactions],
        movements: [movement, ...prev.movements],
        nextDocSeq: prev.nextDocSeq + 1,
      }));

      return { ok: true, data: tx };
    },
    [state, activeAccount.name],
  );

  const value = useMemo<DemoContextValue>(
    () => ({
      state,
      activeAccount,
      setActiveRole,
      resetDemo,
      updateProductUnit,
      createSale,
      receiveStock,
      issueStock,
      adjustStock,
    }),
    [state, activeAccount, setActiveRole, resetDemo, updateProductUnit, createSale, receiveStock, issueStock, adjustStock],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}
