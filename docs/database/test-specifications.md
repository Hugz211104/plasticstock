# PlastiStock — Detailed PostgreSQL Test Specifications

> **EXECUTION STATUS: `NOT EXECUTED`**
> None of the specifications below have been executed yet. Local Docker/WSL 2 is unavailable and customer decisions **D-01**–**D-07** are still `PENDING`.
> Do **not** mark any test as passing until it runs against a real PostgreSQL database (local Supabase or dedicated staging).

---

## T-01: WAC Arithmetic & Historical COGS Stability (`NOT EXECUTED`)
- **Precondition**: SKU `PVC-21` has `quantity_on_hand = 0`, `average_unit_cost = 0`, `inventory_value = 0`; carton conversion `1 thùng = 100 cái`.
- **Steps**:
  1. Receive `1 thùng` (`100 cái`) total `400,000 VND`.
  2. Receive `1 thùng` (`100 cái`) total `600,000 VND`.
  3. Sell `50 cái` @ `6,000 VND` (`line_total = 300,000 VND`).
  4. Receive `50 cái` total `350,000 VND`.
- **Expected DB State**:
  - After step 1: `qty = 100`, `inventory_value = 400,000`, `wac = 4,000.0000`.
  - After step 2: `qty = 200`, `inventory_value = 1,000,000`, `wac = 5,000.0000`.
  - After step 3: `stock_document_items.unit_cost_snapshot = 5,000.0000`, `cogs_total_snapshot = 250,000`; `qty = 150`, `inventory_value = 750,000`, `wac = 5,000.0000`.
  - After step 4: `qty = 200`, `inventory_value = 1,100,000`, `wac = 5,500.0000`.
  - Historical sale line from step 3 **still** reports `cogs_total_snapshot = 250,000` and gross profit `50,000 VND`.

## T-02: Zero-Stock Clamp & Repeated Partial Issue Rounding (`NOT EXECUTED`)
- **Precondition**: Receive `3 cái` total `100,000 VND` (`wac = 33,333.3333`).
- **Steps**:
  1. Issue `1 cái`.
  2. Issue `1 cái`.
  3. Issue final `1 cái`.
- **Expected DB State**:
  - Step 1: `cogs = 33,333`, `inventory_value = 66,667`, `qty = 2`.
  - Step 2: `cogs = 33,333`, `inventory_value = 33,334`, `qty = 1`.
  - Step 3 (full depletion): `cogs = 33,334` (exact remaining `current_value`), `inventory_value = 0`, `wac = 0`, `qty = 0`.
  - `SUM(inventory_ledger.value_delta) = 0` and `SUM(inventory_ledger.quantity_delta) = 0` (zero drift).

## T-03: Per-Product Packaging Conversion (`NOT EXECUTED`)
- **Precondition**: SKU A (`1 thùng = 100 cái`, `1 gói = 10 cái`); SKU B (`1 thùng = 50 cái`, `1 gói = 5 cái`).
- **Steps**:
  1. Receive `2 thùng` SKU A and `2 thùng` SKU B.
  2. Sell `3 gói` SKU A and `3 gói` SKU B.
- **Expected DB State**:
  - SKU A balance = `200 - 30 = 170`.
  - SKU B balance = `100 - 15 = 85`.
  - Attempting to change `base_unit_id` on SKU A or B after ledger entries exist raises an error.
  - Entering `1.5` for a countable unit (`is_countable = true`, `allow_fractional = false`) fails and rolls back; entering `1.500` when `allow_fractional = true` succeeds storing `1.500`.

## T-04: Independent Unit Selling Prices & Snapshot Immutability (`NOT EXECUTED`)
- **Precondition**: SKU A configured with `thùng = 500,000`, `gói = 55,000`, `cái = 6,000` (not derived from `6,000 × factor`).
- **Steps**:
  1. Post sale of `1 thùng`, `1 gói`, and `1 cái`.
  2. Update `cái` selling price to `7,000` and rename product.
- **Expected DB State**:
  - `gói` price remains `55,000`; `thùng` price remains `500,000`.
  - Previously posted sale lines retain original `product_name_snapshot`, `sku_code_snapshot`, `unit_name_snapshot`, `conversion_factor_snapshot`, `unit_price_snapshot` (`6,000`), `discount_amount`, and `line_total`.

## T-05: Credit Sales Validation (`NOT EXECUTED`)
- **Steps**:
  1. Post `sale` with `customer_id = NULL` and no payment (unpaid).
  2. Post `sale` with `customer_id = NULL` and partial payment (`paid_amount < total_amount`).
  3. Post `sale` with `customer_id = NULL` and full cash payment (`paid_amount = total_amount`).
  4. Post `sale` with named `customer_id` and no payment (unpaid).
- **Expected DB State**:
  - Cases 1 & 2 rejected (`CREDIT_CUSTOMER_REQUIRED` / `CHECK` constraint violation) with zero stock/ledger changes.
  - Case 3 succeeds with `payment_status = 'paid'` and `payments.counterparty_type = 'walk_in'`.
  - Case 4 succeeds with `payment_status = 'unpaid'`.

## T-06: Partial Payments & Overpayment Prevention (`NOT EXECUTED`)
- **Precondition**: Posted credit sale for `500,000 VND` (named customer).
- **Steps**:
  1. `record_payment(200,000)` with key `K1`.
  2. Replay `record_payment(200,000)` with same key `K1`.
  3. `record_payment(300,000)` with key `K2`.
  4. Attempt `record_payment(1,000)` with key `K3`.
- **Expected DB State**:
  - Step 1: `paid_amount = 200,000`, `payment_status = 'partial'`.
  - Step 2: returns `{ replayed: true }`, balance unchanged (`200,000`).
  - Step 3: `paid_amount = 500,000`, `payment_status = 'paid'`.
  - Step 4: rejected (`OVERPAYMENT_NOT_ALLOWED`).

## T-07: Payment Reversal & Duplicate Refund Prevention (`NOT EXECUTED`)
- **Precondition**: Sale (`500,000 VND`) has payment `P1` (`200,000`) and `P2` (`300,000`).
- **Steps**:
  1. Call `reverse_payment(P1, keyA, 'Nhập sai số tiền')`.
  2. Execute two **concurrent** `reverse_payment(P2, keyB, ...)` and `reverse_payment(P2, keyC, ...)` via `Promise.all`.
- **Expected DB State**:
  - `P1` row untouched; compensating `reversal` row references `reverses_payment_id = P1`.
  - Exactly **one** reversal succeeds for `P2`; the other fails with `DUPLICATE_REFUND` (`23505` from `UNIQUE (reverses_payment_id)`).
  - Document `paid_amount = 0`, `payment_status = 'unpaid'`.

## T-08: Document Reversal With Linked Payments (`NOT EXECUTED`)
- **Precondition**: Posted sale (`500,000 VND`) with 2 active payments (`200,000` + `300,000`).
- **Steps**:
  1. Call `reverse_stock_document(saleId, key1, 'Khách trả hàng', p_refund_payments := false)`.
  2. Call `reverse_stock_document(saleId, key2, 'Khách trả hàng', p_refund_payments := true)`.
  3. Call `reverse_stock_document(saleId, key3, 'Thử đảo lần 2', p_refund_payments := true)`.
- **Expected DB State**:
  - Step 1 fails with `LINKED_PAYMENTS_EXIST` (no stock or payment mutated).
  - Step 2 atomically creates `reversal` doc, restores exact `quantity_delta` and `value_delta` on `inventory_ledger`, updates `inventory_balances`, inserts 2 refund rows into `payments`, marks original `status = 'reversed'`.
  - Step 3 fails (already reversed / `UNIQUE (reversed_document_id)`).
  - Reversing a `receive` document whose stock was already sold fails with `INSUFFICIENT_STOCK`.

## T-09: Concurrency, Deadlock Prevention & Idempotency (`NOT EXECUTED`)
- **Steps**:
  1. Balance = `10`: User 1 and User 2 concurrently (`Promise.all`) post sales of `7` each.
  2. Multi-SKU deadlock check: User 1 posts `[SKU_A, SKU_B]` while User 2 concurrently posts `[SKU_B, SKU_A]`.
  3. Replay same `idempotency_key` for two concurrent `post_stock_document` calls; reuse same key on a **different** document.
- **Expected DB State**:
  - Over-issue: exactly 1 succeeds (`balance = 3`), 1 fails (`INSUFFICIENT_STOCK`).
  - Opposite-order multi-SKU: both succeed (or clean business error), **zero** PostgreSQL deadlocks (`40P01`).
  - Same key / same doc: single movement, second call returns `replayed: true`. Same key / different doc: `IDEMPOTENCY_KEY_CONFLICT` (`23505`).
  - `reconcile_inventory()` returns **0 rows**.

## T-10: Equal-Permission RLS, Active Account Checks & Audit Attribution (`NOT EXECUTED`)
- **Steps**:
  1. Unauthenticated (`anon`) reads every table and calls every RPC.
  2. Deactivated user (`is_active = false`) calls `post_stock_document` and reads `inventory_balances`.
  3. Active User 1 edits SKU price; Active User 2 posts sale and reverses payment.
  4. Active User 1 & 2 attempt direct `INSERT`/`UPDATE`/`DELETE` on `inventory_balances`, `inventory_ledger`, `payments`, and `audit_logs`.
- **Expected DB State**:
  - Steps 1, 2, and 4 all rejected (`42501` / 0 rows).
  - Step 3 succeeds identically for both active accounts.
  - `audit_logs` records exact `actor_id` (User 1 vs User 2), `action`, `entity_type`, `entity_id`, `created_at`, `before_data`, and `after_data`.

## T-11: Concurrent Same-Key Idempotency & Payload Hash Conflict (`NOT EXECUTED`)
- **Steps**:
  1. Fire two concurrent `Promise.all` calls to `post_stock_document(D1, K1, {amount: 100000})` by User 1.
  2. Replay `K1` with different payload `{amount: 50000}` (User 1) and with same payload by User 2.
  3. Trigger a failing transaction (e.g., `INSUFFICIENT_STOCK`) with key `K2`, then retry `K2` after restocking.
- **Expected DB State**:
  - Step 1: exactly 1 business mutation; both calls succeed with identical `total_amount` / `paid_amount`; second returns `replayed: true`.
  - Step 2: both mismatched payload and different `actor_id` raise `IDEMPOTENCY_KEY_CONFLICT` (`23505`).
  - Step 3: failed transaction rolls back its `idempotency_keys` `'processing'` row so retrying `K2` executes cleanly.

## T-12: `reverse_payment` vs `reverse_stock_document` Deadlock Freedom (`NOT EXECUTED`)
- **Steps**: Run `Promise.all([reverse_payment(P1, K1, 'err'), reverse_stock_document(D1, K2, 'err', true)])` where `P1` belongs to `D1`.
- **Expected DB State**: Zero PostgreSQL deadlocks (`40P01`). One operation serializes cleanly ahead of the other via Tier 1 (`stock_documents`) -> Tier 2 (`payments`) lock order.

## T-13: Zero-Stock Positive `adjust`, Malformed JSONB & Reversal Numbering (`NOT EXECUTED`)
- **Steps**:
  1. Post positive `adjust` when SKU balance = `0` without `unit_cost_snapshot`; then with explicit `unit_cost_snapshot = 4500`.
  2. Call `post_stock_document(D, K, '{"amount":"abc"}'::jsonb)`.
  3. Create a manual doc numbered `REV-PN-001`, then reverse `PN-001`.
- **Expected DB State**:
  - Step 1: missing cost raises `ADJUST_COST_REQUIRED` (`23514`); explicit cost succeeds and sets `average_unit_cost = 4500`.
  - Step 2: raises `INVALID_INITIAL_PAYMENT` (`23514`), not raw `22P02`.
  - Step 3: reversal succeeds using unique sequence suffix `REV-PN-001-<seq>`.

## T-14: GUC Guard Field Immutability (`NOT EXECUTED`)
- **Steps**: Under direct test-harness SQL with `app.allow_doc_reversal = 'on'` or `app.allow_payment_sync = 'on'`, attempt to alter `total_amount`, `customer_id`, or `posted_by` on a posted document.
- **Expected DB State**: Rejected with `DOCUMENT_IMMUTABLE` (`P0001`). Confirm GUCs read `'off'` after RPCs complete.

## T-15: Trigger Function Privilege Lockdown (`NOT EXECUTED`)
- **Steps**: As `anon` and `authenticated`, attempt direct RPC calls to `set_updated_at()`, `log_row_audit()`, `guard_*()`, `claim_idempotency_key()`, `complete_idempotency_key()`.
- **Expected DB State**: All denied with `42501` (`permission denied`).
