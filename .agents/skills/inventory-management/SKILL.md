---
name: inventory-management
description: >-
  Core business-domain guide for PlastiStock plastic-store inventory operations.
  Activate when designing or implementing products, SKUs, per-product units of measure,
  unit conversions, independent selling prices, historical transaction snapshots,
  receiving/issuing/sales documents, inventory balances, transaction ledger, stock
  adjustments, receivables/payables coupling, reconciliation, negative stock prevention,
  concurrency locking, idempotency, atomic posting, or document reversals and cancellations.
---

# Inventory Management (PlastiStock Core Domain)

This is the **highest-priority business-domain skill** in PlastiStock, aligned with the confirmed Business Requirements Baseline (`1` physical warehouse, `~50` SKUs, `2` equal-permission accounts, no barcode or Excel import). Defer generic PostgreSQL syntax/CLI to `supabase-postgres`, auth/RLS enforcement to `auth-rbac-security`, and frontend styling to `modern-admin-ui`.

## Mandatory Domain Invariants

### 1. Products & SKU Management
- Separate conceptual **product** (e.g., *Ống PVC*, *Màng PE*, *Túi HDPE*, *Hộp nhựa PP*) from sellable/stockable **SKU** (unique variant).
- Every SKU must have a unique immutable `sku_code`, exactly one immutable **base unit of measure** (`base_unit_id`) once stock movements exist, and a soft lifecycle flag (`is_active`).
- Barcode fields and legacy Excel import are **not** required for MVP.
- **Never** hard-delete a product or SKU referenced by any document or ledger row; deactivate it instead.

### 2. Per-Product Unit-of-Measure & Conversion
- **Inventory storage**: Always stored and summed in each SKU's **base unit** (e.g., *cái*).
- **Purchasing**: Goods are received by **carton** (*thùng*, `is_purchase_unit = true`).
- **Sales**: Goods are sold by **carton** (*thùng*), **pack** (*gói*), or **individual item** (*cái*, `is_sales_unit = true`).
- **Configurable per product**: Every SKU configures its own `sku_unit_conversions.factor_to_base` (e.g., `1 thùng = 100 cái`, `1 gói = 10 cái`, `1 cái = 1 cái`). Never assume a single global conversion across all products.
- Compute `base_quantity = entered_quantity * conversion_factor_snapshot` using exact `numeric(14, 4)` arithmetic in PostgreSQL.
- Validate factors are strictly positive (`> 0`) and base unit self-conversion = `1`.
- Forbid changing a SKU's `base_unit_id` after its first ledger entry.

### 3. Independent Selling Prices & Historical Snapshots
- Each sales unit configured for a SKU carries its own **independent `selling_price`** in VND (`bigint`, e.g., carton `500,000`, pack `55,000`, item `6,000`).
- **Never** auto-calculate or derive a packaging unit's selling price from the base-unit price.
- At posting time, persist immutable snapshots on every `stock_document_items` line:
  - `product_name_snapshot`
  - `sku_code_snapshot`
  - `unit_name_snapshot`
  - `conversion_factor_snapshot`
  - `unit_price_snapshot`
  - `entered_quantity` & `base_quantity`
  - `discount_amount`
  - `line_total`
- Updating product names, conversion factors, or selling prices later **must never** alter historical transactions, invoices, or reports.

### 4. Document Lifecycle (Receiving, Issuing, Sales, Adjustment, Reversal)
- Supported `doc_type` values:
  - **`receive` (*Phiếu nhập*)**: carton purchasing; increases stock (`+base_quantity`).
  - **`issue` (*Phiếu xuất*)**: non-sale stock out; decreases stock (`-base_quantity`).
  - **`sale` (*Phiếu bán hàng*)**: carton/pack/item sales with independent prices, discounts, totals, and customer receivables; decreases stock (`-base_quantity`).
  - **`adjust` (*Phiếu điều chỉnh / Kiểm kê*)**: signed delta after stocktake with mandatory `reason`.
  - **`reversal` (*Phiếu đảo*)**: compensating document linked via `reversed_document_id`.
- Allowed state machine transitions:
  - `draft` -> `posted` (atomic RPC only; records snapshots + ledger + balances + audit log)
  - `draft` -> `cancelled` (no ledger impact; records who/when/why + audit log)
  - `posted` -> `reversed` (compensating reversal document/entries only; **never** mutate back to `draft` or `DELETE`)
- Lock document header and line items once status leaves `draft` (reject edits via DB trigger/RPC).

### 5. Inventory Balances & Transaction Ledger
- **`inventory_ledger`** is strictly **append-only** (no `UPDATE`/`DELETE` grants or policies).
- **`inventory_balances`** stores current `quantity_on_hand` in base units keyed by **`sku_id`** (single physical warehouse).
- **Invariant**: For every `sku_id`:
  `inventory_balances.quantity_on_hand == COALESCE(SUM(inventory_ledger.quantity_delta), 0)`
- Frontend code **never** writes directly to `inventory_balances` or `inventory_ledger`.

### 6. Negative Stock Prevention
- Enforce `CHECK (quantity_on_hand >= 0)` on `inventory_balances`.
- Inside posting/reversal RPCs, lock the balance row first, verify `current_qty + delta >= 0`, and raise `INSUFFICIENT_STOCK` on violation—rolling back the entire transaction atomically.

### 7. Concurrent Stock Operations (Deadlock Prevention)
- Even with 2 accounts using desktop & mobile simultaneously, pre-insert missing `sku_id` balance rows (`INSERT ... ON CONFLICT (sku_id) DO NOTHING`) and acquire `SELECT ... FOR UPDATE` locks in deterministic sorted order (`ORDER BY sku_id`).

### 8. Idempotent Operations
- Every posting, payment, and reversal RPC requires a client-generated UUID `p_idempotency_key` persisted in a `UNIQUE` constraint inside the same transaction.
- Replaying the same key for the same document/operation returns `{ replayed: true }` without double-posting; reusing a key for a different target raises `IDEMPOTENCY_KEY_CONFLICT` (`23505`).

### 9. Receivables, Payables & Audit Trail
- Track customer receivables (*công nợ phải thu*) and supplier payables (*công nợ phải trả*) through immutable/reversible `payments` entries linked to counterparties/documents (atomic updates to `paid_amount` and `payment_status`).
- Record `audit_logs` on every material change with `actor_id`, `action`, `entity_type`, `entity_id`, timestamp, and `before_data`/`after_data`.

### 10. Stock Adjustments & Reconciliation
- Run `reconcile_inventory()` comparing `inventory_balances.quantity_on_hand` against `SUM(inventory_ledger.quantity_delta)`. Any non-zero discrepancy is a **Blocker** incident—never patch balances manually.

## References

- [references/ledger-and-rpc.md](./references/ledger-and-rpc.md) — Single-warehouse schema outline with independent selling prices & snapshots, deadlock-free atomic `post_stock_document` RPC pattern, reversal pattern, and reconciliation SQL.

## Verification Checklist

- [ ] Per-product conversion factors configured independently; base unit immutable after first movement.
- [ ] Each sales unit carries its own independent `selling_price` (never derived from base-unit price).
- [ ] Every posted line snapshots product name, SKU, unit name, conversion factor, price, qty, discount, and line total.
- [ ] `inventory_ledger` is append-only; `inventory_balances` keyed by `sku_id` with `CHECK >= 0`.
- [ ] Posting locks `inventory_balances` in deterministic `ORDER BY sku_id` order and handles `idempotency_key` replay/conflict.
- [ ] Reversal creates compensating entries, respects negative stock rules, blocks double-reversal, and logs `audit_logs`.
- [ ] Reconciliation query returns **0** mismatched rows after every test suite and stocktake.
