# PlastiStock Testing Patterns Reference

## 1. Vitest Unit Test (Zod Validation & Unit Conversion)

```ts
import { describe, expect, it } from 'vitest';
import { stockDocumentSchema } from '@/features/documents/schema';

describe('stockDocumentSchema', () => {
  it('rejects empty item lists and non-positive quantities', () => {
    const result = stockDocumentSchema.safeParse({
      warehouseId: crypto.randomUUID(),
      items: [{ skuId: crypto.randomUUID(), unitId: crypto.randomUUID(), quantity: 0 }],
    });
    expect(result.success).toBe(false);
  });

  it('accepts a valid single-line document', () => {
    const result = stockDocumentSchema.safeParse({
      warehouseId: crypto.randomUUID(),
      items: [{ skuId: crypto.randomUUID(), unitId: crypto.randomUUID(), quantity: 5 }],
    });
    expect(result.success).toBe(true);
  });
});
```

## 2. React Testing Library Component Test

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReverseDocumentDialog } from '@/features/documents/ReverseDocumentDialog';

describe('ReverseDocumentDialog', () => {
  it('requires a reason before confirming reversal', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(
      <ReverseDocumentDialog
        open
        documentCode="PN-0001"
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    await user.click(screen.getByRole('button', { name: /đảo phiếu/i }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText(/vui lòng nhập lý do/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/lý do đảo phiếu/i), 'Nhập nhầm số lượng');
    await user.click(screen.getByRole('button', { name: /đảo phiếu/i }));
    expect(onConfirm).toHaveBeenCalledWith('Nhập nhầm số lượng');
  });
});
```

## 3. Concurrent Stock Issue & Idempotency Integration Test (Pattern)

Run against local Supabase (`supabase start` + `supabase db reset`) using authenticated test user clients (never reuse `service_role` to simulate app user calls):

```ts
import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

it('prevents negative stock on concurrent issues for the same SKU', async () => {
  // Precondition: SKU balance is 10; docA issues 7, docB issues 7 (both status = 'draft')
  const [resA, resB] = await Promise.all([
    user1Client.rpc('post_stock_document', {
      p_document_id: docAId,
      p_idempotency_key: crypto.randomUUID(),
    }),
    user2Client.rpc('post_stock_document', {
      p_document_id: docBId,
      p_idempotency_key: crypto.randomUUID(),
    }),
  ]);

  const succeeded = [resA, resB].filter((r) => !r.error);
  const failed = [resA, resB].filter((r) => r.error);

  expect(succeeded).toHaveLength(1);
  expect(failed).toHaveLength(1);
  expect(failed[0]?.error?.message).toContain('INSUFFICIENT_STOCK');

  const { data: balance } = await user1Client
    .from('inventory_balances')
    .select('quantity_on_hand')
    .eq('sku_id', skuId)
    .single();

  expect(Number(balance?.quantity_on_hand)).toBe(3);
});

it('replays identical idempotency key without double posting', async () => {
  const key = crypto.randomUUID();

  const first = await user1Client.rpc('post_stock_document', {
    p_document_id: receiveDocId,
    p_idempotency_key: key,
  });
  const second = await user1Client.rpc('post_stock_document', {
    p_document_id: receiveDocId,
    p_idempotency_key: key,
  });

  expect(first.error).toBeNull();
  expect(second.error).toBeNull();
  expect(second.data?.replayed).toBe(true);
});
```

Keep an integration teardown assertion that runs the reconciliation query and expects `0` rows.

## 4. Playwright Critical E2E Flows

1. **Auth & equal-permission parity**: Unauthenticated redirect to login; Account 1 and Account 2 can access all store features.
2. **Master data & independent pricing**: Create product + SKU with per-product conversions (`1 thùng = 100 cái`, `1 gói = 10 cái`, `1 cái = 1 cái`) and independent selling prices (`500,000`, `55,000`, `6,000 VND`).
3. **Receive flow (carton)**: Create *Phiếu nhập* (`2 thùng`), post (*Ghi sổ*), assert balance shows `200 cái`.
4. **Sale flow & snapshot immutability**: Sell `1 gói` (`55,000 VND`), change pack selling price to `60,000 VND`, verify old invoice still shows `55,000 VND` and `190 cái` remaining.
5. **Negative-stock block**: Attempt to sell `200 cái` when balance is `190 cái`, verify Vietnamese insufficient-stock error and unchanged balance.
6. **Reversal & audit log**: Reverse a posted receipt (with reason), verify original shows `Đã đảo`, compensating entry exists in *Sổ kho*, and *Nhật ký thao tác* shows the exact user.
7. **Mobile check (`390×844`)**: Verify navigation drawer, card-list inventory view, and zero horizontal overflow.

Tip: Cache authenticated sessions via Playwright `storageState` projects so specs run fast without repeating login UI on every test.
