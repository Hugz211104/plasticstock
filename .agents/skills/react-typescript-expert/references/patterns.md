# React, TypeScript & Vite Reference Patterns

## 1. Strict `tsconfig.json` Baseline

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "noEmit": true
  }
}
```

## 2. Typed Vite Environment (`src/vite-env.d.ts`)

```ts
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
```

Validate env presence once at app bootstrap (fail fast in dev/prod with a clear error rather than failing deep inside a query).

## 3. TanStack Query v5 Key Factory & Stock Mutation

```ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export const inventoryKeys = {
  all: ['inventory'] as const,
  balances: (filters: { search?: string }) =>
    [...inventoryKeys.all, 'balances', filters] as const,
  ledger: (skuId: string) => [...inventoryKeys.all, 'ledger', skuId] as const,
  document: (id: string) => [...inventoryKeys.all, 'document', id] as const,
};

export function useInventoryBalances(filters: { search?: string }) {
  return useQuery({
    queryKey: inventoryKeys.balances(filters),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('inventory_balances')
        .select('sku_id, quantity_on_hand, updated_at')
        .limit(100);
      if (error) throw error;
      return data;
    },
    staleTime: 10_000,
    gcTime: 5 * 60_000,
  });
}

export function usePostStockDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { documentId: string; idempotencyKey: string }) => {
      const { data, error } = await supabase.rpc('post_stock_document', {
        p_document_id: input.documentId,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.all });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.document(variables.documentId),
      });
    },
  });
}
```

Key notes:
- Do **not** optimistically update `quantity_on_hand`; wait for the server transaction to succeed and invalidate queries.
- Use `isPending` (mutation/query initial absence of data) and `isLoading` (`isPending && isFetching`) consistently.

## 4. React Hook Form + Zod Multi-Line Input Pattern

```ts
import { z } from 'zod';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

export const stockItemSchema = z.object({
  skuId: z.uuid('Vui lòng chọn mã hàng'),
  unitId: z.uuid('Vui lòng chọn đơn vị tính'),
  quantity: z
    .number({ error: 'Số lượng phải là số' })
    .positive('Số lượng phải lớn hơn 0'),
});

export const stockDocumentSchema = z.object({
  warehouseId: z.uuid('Vui lòng chọn kho'),
  note: z.string().max(500, 'Ghi chú tối đa 500 ký tự').optional(),
  items: z.array(stockItemSchema).min(1, 'Cần ít nhất một dòng hàng hóa'),
});

export type StockDocumentFormValues = z.infer<typeof stockDocumentSchema>;

export function useStockDocumentForm(defaultValues?: Partial<StockDocumentFormValues>) {
  const form = useForm<StockDocumentFormValues>({
    resolver: zodResolver(stockDocumentSchema),
    defaultValues: {
      warehouseId: '',
      note: '',
      items: [{ skuId: '', unitId: '', quantity: 1 }],
      ...defaultValues,
    },
  });

  const itemsArray = useFieldArray({
    control: form.control,
    name: 'items',
  });

  return { form, itemsArray };
}
```

Note: Example uses **Zod v4** (`z.uuid()`, unified `{ error }` option). If the project pins Zod v3, replace with `z.string().uuid()` and `{ invalid_type_error }`. When binding `<input type="number" />` with `register`, pass `{ valueAsNumber: true }` so RHF supplies a `number` (or `NaN`, caught by Zod) rather than a numeric string.

## 5. Error Boundary (Minimal Class Wrapper)

React still requires a class component (or an approved lightweight boundary helper) for render-time error boundaries:

```tsx
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  fallback: (reset: () => void) => ReactNode;
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class SectionErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI boundary caught error:', error, info.componentStack);
  }

  reset = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    return this.state.hasError ? this.props.fallback(this.reset) : this.props.children;
  }
}
```
