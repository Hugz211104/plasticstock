# PlastiStock — Database Architecture Proposal (Final Pre-Migration Review)

> **Status**: Synchronized with [Business Requirements Baseline](../business-requirements.md) (including 6 **PROPOSED** MVP defaults marked below — **pending customer confirmation**).
> **No production migrations have been executed.**

---

## 1. Confirmed & Proposed Architectural Decisions

| Area | Status | Decision |
| :--- | :--- | :--- |
| Physical warehouses | **Confirmed** | Single physical warehouse (`inventory_balances` keyed by `sku_id`). |
| Accounts & permissions | **Confirmed** | 2 active accounts with **equal business permissions** (`public.current_user_is_active()`). No `OWNER`/`MANAGER`/`STAFF` hierarchy. |
| Packaging & selling prices | **Confirmed** | Per-product conversion factors; carton receiving; carton/pack/item sales with **independent VND selling prices**. |
| Historical snapshots | **Confirmed** | Immutable snapshots on `stock_document_items`: product name, SKU, unit name, conversion factor, unit price, qty, discount, line total. |
| No barcode / Excel import | **Confirmed** | Omitted from MVP schema. |
| Quantity & factor precision | **PROPOSED** | `numeric(18, 3)` for quantities; `numeric(18, 6)` for conversion factors; integer enforcement unless SKU/unit allows fractional (`allow_fractional = true`). |
| Discounts | **PROPOSED** | Line-level only (`discount_type` in `'none'`, `'fixed_vnd'`, `'percent'`); no document-level discount in MVP. |
| Purchase cost / WAC / COGS | **PROPOSED** | Track `average_unit_cost numeric(18, 4)` per base unit on `inventory_balances`; recalculate WAC on receiving; snapshot `unit_cost_snapshot` & `cogs_total_snapshot` on sales at posting time. |
| Credit sales | **PROPOSED** | Require non-null `customer_id` whenever `payment_status in ('unpaid', 'partial')` on `sale` documents; walk-in (`customer_id IS NULL`) allowed only when fully paid. |
| Payments & reversals | **PROPOSED** | Append-only `payments` table; explicit reversal/refund records (`reverses_payment_id UNIQUE`); document reversal accounts for all linked payments and prevents duplicate refunds. |
| Printing | **PROPOSED** | Thermal 80mm receipt in MVP; A4 reports secondary. |

---

## 2. Database Schema Proposal

All tables reside in `public`, enable RLS in the same migration, use `timestamptz` defaulting to `now()`, and use `ON DELETE RESTRICT` on historical references. Zero `float`/`double precision` columns.

### 2.1 Identity & Audit Logs

| Table | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| `user_profiles` | `id uuid PK FK -> auth.users`, `full_name text`, `is_active boolean`, `created_at`, `updated_at` | Equal permissions for active rows (`is_active = true`). No `role` column. |
| `audit_logs` | `id bigint IDENTITY PK`, `actor_id uuid FK -> auth.users`, `action text`, `entity_type text`, `entity_id text`, `before_data jsonb`, `after_data jsonb`, `created_at timestamptz` | Append-only (zero client write policies); indexes `(entity_type, entity_id, created_at desc)`, `(actor_id, created_at desc)`. |
| `idempotency_keys` | `key uuid PK`, `actor_id uuid FK -> auth.users`, `operation text`, `target_id uuid`, `request_hash text(64)`, `response jsonb`, `status text ('processing'|'completed')`, `created_at`, `completed_at` | Internal RPC-only table (zero client policies); enforces canonical `(actor_id, operation, target_id, request_hash)` validation and concurrent replay safety under `READ COMMITTED`. |

### 2.2 Catalog, Units, Per-Product Conversions & Independent Prices

| Table | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| `categories` | `id uuid PK`, `code text UNIQUE`, `name text`, `description text`, `is_active boolean`, `created_at`, `updated_at` | `CHECK (length(trim(code)) > 0)` |
| `units` | `id uuid PK`, `code text UNIQUE`, `name text`, `is_countable boolean`, `is_active boolean` | Countable units (e.g., *thùng*, *gói*, *cái*) enforce integer quantities by default unless SKU explicitly opts in. |
| `products` | `id uuid PK`, `category_id uuid FK -> categories`, `name text`, `description text`, `is_active boolean`, `created_at`, `updated_at` | Index on `category_id`. |
| `product_skus` | `id uuid PK`, `product_id uuid FK -> products`, `sku_code text UNIQUE`, `name text`, `attributes jsonb`, `base_unit_id uuid FK -> units`, `allow_fractional boolean default false`, `min_stock_level numeric(18,3)`, `is_active boolean`, `created_at`, `updated_at` | `CHECK (min_stock_level >= 0)`; trigger blocks changing `base_unit_id` after first ledger entry; indexes on `product_id`, `base_unit_id`. |
| `sku_unit_conversions` | `id uuid PK`, `sku_id uuid FK -> product_skus`, `unit_id uuid FK -> units`, `factor_to_base numeric(18,6)`, `selling_price bigint NULL`, `is_purchase_unit boolean`, `is_sales_unit boolean`, `is_active boolean`, `updated_at timestamptz` | `UNIQUE (sku_id, unit_id)`; `CHECK (factor_to_base > 0)`; `CHECK (selling_price is null or selling_price >= 0)`; `CHECK (not is_sales_unit or selling_price is not null)`; index on `sku_id`. |

### 2.3 Counterparties

| Table | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| `suppliers` | `id uuid PK`, `code text UNIQUE`, `name text`, `phone text`, `address text`, `note text`, `is_active boolean`, `created_by uuid`, `created_at`, `updated_at` | Partial index `WHERE is_active = true`. |
| `customers` | `id uuid PK`, `code text UNIQUE`, `name text`, `phone text`, `address text`, `note text`, `is_active boolean`, `created_by uuid`, `created_at`, `updated_at` | Partial index `WHERE is_active = true`. |

### 2.4 Documents, Balances (with WAC), Ledger & Immutable Payments

| Table | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| `stock_documents` | `id uuid PK`, `doc_number text UNIQUE`, `doc_type text`, `status text`, `supplier_id uuid FK NULL`, `customer_id uuid FK NULL`, `subtotal_amount bigint`, `line_discount_total bigint`, `total_amount bigint`, `paid_amount bigint`, `payment_status text`, `due_date date NULL`, `note text`, `reason text`, `idempotency_key uuid UNIQUE`, `reversed_document_id uuid UNIQUE FK -> stock_documents`, `created_by uuid`, `posted_by uuid`, `posted_at timestamptz`, `cancelled_by uuid`, `cancelled_at timestamptz`, `cancel_reason text`, `created_at`, `updated_at` | `CHECK (doc_type in ('receive','issue','sale','adjust','reversal'))`; `CHECK (status in ('draft','posted','cancelled','reversed'))`; `CHECK (payment_status in ('not_applicable','unpaid','partial','paid'))`; `CHECK (doc_type <> 'sale' or payment_status = 'paid' or customer_id is not null)` (**PROPOSED**: credit sales require named customer); **no document-level discount column in MVP**; `CHECK (paid_amount >= 0 and paid_amount <= total_amount or doc_type = 'reversal')`; trigger locks header when `status <> 'draft'`; indexes `(doc_type, status, created_at desc)`, `(customer_id, payment_status)`, `(supplier_id, payment_status)`. |
| `stock_document_items` | `id uuid PK`, `document_id uuid FK -> stock_documents`, `sku_id uuid FK -> product_skus`, `unit_id uuid FK -> units`, `entered_quantity numeric(18,3)`, `product_name_snapshot text`, `sku_code_snapshot text`, `unit_name_snapshot text`, `conversion_factor_snapshot numeric(18,6)`, `base_quantity numeric(18,3)`, `unit_price_snapshot bigint`, `discount_type text`, `discount_value numeric(18,3)`, `discount_amount bigint`, `line_total bigint`, `unit_cost_snapshot numeric(18,4)`, `cogs_total_snapshot bigint`, `note text` | `CHECK (entered_quantity <> 0)`; `CHECK (discount_type in ('none','fixed_vnd','percent'))`; `CHECK (discount_value >= 0)`; `CHECK (discount_type <> 'percent' or discount_value <= 100)`; `CHECK (discount_amount >= 0 and line_total >= 0)`; `CHECK (conversion_factor_snapshot is null or conversion_factor_snapshot > 0)`; `CHECK (unit_cost_snapshot is null or unit_cost_snapshot >= 0)`; trigger blocks mutation unless parent `status = 'draft'`; indexes on `document_id`, `sku_id`. |
| `inventory_balances` | `sku_id uuid PK FK -> product_skus`, `quantity_on_hand numeric(18,3)`, `average_unit_cost numeric(18,4)`, `inventory_value bigint`, `updated_at timestamptz` | `CHECK (quantity_on_hand >= 0)`; `CHECK (average_unit_cost >= 0)`; `CHECK (inventory_value >= 0)`; **no direct client INSERT/UPDATE/DELETE policies**. |
| `inventory_ledger` | `id bigint IDENTITY PK`, `document_id uuid FK`, `document_item_id uuid FK`, `sku_id uuid FK`, `movement_type text`, `entered_unit_id uuid FK`, `entered_quantity numeric(18,3)`, `conversion_factor_snapshot numeric(18,6)`, `quantity_delta numeric(18,3)`, `unit_cost_snapshot numeric(18,4)`, `value_delta bigint`, `balance_after numeric(18,3)`, `average_cost_after numeric(18,4)`, `reverses_ledger_id bigint UNIQUE FK -> inventory_ledger`, `created_by uuid`, `created_at timestamptz` | `CHECK (movement_type in ('receive','issue','sale','adjust','reversal'))`; `CHECK (quantity_delta <> 0)`; `CHECK (balance_after >= 0)`; `UNIQUE (reverses_ledger_id)` prevents double ledger reversal; **append-only**; indexes `(sku_id, created_at desc)`, `(document_id)`. |
| `payments` | `id uuid PK`, `document_id uuid FK NULL -> stock_documents`, `counterparty_type text`, `customer_id uuid FK NULL`, `supplier_id uuid FK NULL`, `direction text`, `payment_kind text`, `amount bigint`, `payment_method text`, `paid_at timestamptz`, `note text`, `idempotency_key uuid UNIQUE`, `reverses_payment_id uuid UNIQUE FK -> payments`, `created_by uuid`, `created_at timestamptz` | `CHECK (counterparty_type in ('customer','supplier','walk_in'))`; `CHECK (direction in ('in','out'))`; `CHECK (payment_kind in ('payment','refund','reversal'))`; `CHECK (amount > 0)`; `CHECK ((counterparty_type = 'customer' and customer_id is not null and supplier_id is null) or (counterparty_type = 'supplier' and supplier_id is not null and customer_id is null) or (counterparty_type = 'walk_in' and customer_id is null and supplier_id is null))`; **`UNIQUE (reverses_payment_id)`** blocks duplicate refunds/reversals; **append-only**; indexes `(document_id)`, `(customer_id, paid_at desc)`, `(supplier_id, paid_at desc)`. |

---

## 3. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    user_profiles ||--o{ audit_logs : records
    categories ||--o{ products : categorizes
    products ||--o{ product_skus : has_variants
    units ||--o{ product_skus : base_unit
    product_skus ||--o{ sku_unit_conversions : configures_units_and_prices
    units ||--o{ sku_unit_conversions : packaging_unit

    suppliers ||--o{ stock_documents : supplies
    customers ||--o{ stock_documents : buys
    stock_documents ||--o{ stock_document_items : contains
    product_skus ||--o{ stock_document_items : references
    units ||--o{ stock_document_items : entered_in
    stock_documents |o--o| stock_documents : reverses

    product_skus ||--o| inventory_balances : stock_and_wac
    stock_documents ||--o{ inventory_ledger : generates
    stock_document_items |o--o{ inventory_ledger : line_origin
    product_skus ||--o{ inventory_ledger : moves
    inventory_ledger |o--o| inventory_ledger : compensates

    stock_documents |o--o{ payments : settles
    customers |o--o{ payments : pays_receivable
    suppliers |o--o{ payments : receives_payable
    payments |o--o| payments : reverses_once
```

---

## 4. WAC Calculation & Cost Snapshot Rules (**PROPOSED**)

1. **Receiving (`receive`)**:
   - Receiving cost per base unit = `line_total / base_quantity` (or `entered_unit_cost / factor_to_base`).
   - New WAC (`numeric(18, 4)`):
     $$\text{new\_wac} = \frac{(\text{current\_qty} \times \text{current\_wac}) + \text{receive\_value}}{\text{current\_qty} + \text{receive\_base\_qty}}$$
   - Update `inventory_balances.average_unit_cost = round(new_wac, 4)` and `inventory_value = current_value + receive_value`.
2. **Sales / Issues (`sale`, `issue`)**:
   - Snapshot `unit_cost_snapshot = current_wac` onto `stock_document_items` and `inventory_ledger`.
   - Snapshot `cogs_total_snapshot = round(base_quantity * current_wac)::bigint` on `stock_document_items`.
   - `value_delta = -cogs_total_snapshot` (if `new_qty = 0`, clamp `inventory_value = 0` so zero residual pennies remain!).
   - WAC does **not** change on outflow.
3. **Stock Adjustments (`adjust`)**:
   - Outflow adjustment uses `current_wac` (same as issue); inflow adjustment uses `current_wac` (or explicitly entered cost when provided).
4. **Reversal (`reversal`)**:
   - Uses the exact `unit_cost_snapshot` and `value_delta` recorded on the original `inventory_ledger` row (negated), recomputing `average_unit_cost = CASE WHEN new_qty = 0 THEN 0 ELSE round(new_value / new_qty, 4) END`.
5. **Historical Profit Stability**:
   - Gross profit on a historical sale = `line_total - cogs_total_snapshot`. Never recompute historical COGS from the current `inventory_balances.average_unit_cost`.

---

## 5. Atomic RPC Contracts

All write RPCs use `SECURITY DEFINER`, `SET search_path = ''`, verify `public.current_user_is_active()`, use `public.idempotency_keys` (`claim_idempotency_key` / `complete_idempotency_key`), follow the global lock hierarchy **`stock_documents -> payments (ORDER BY id) -> inventory_balances (ORDER BY sku_id) -> inventory_ledger`**, write `audit_logs`, and revoke `EXECUTE` from `public, anon`. See [semantic-audit-report.md](./semantic-audit-report.md) for the complete error-token contract and privilege matrix.

### 5.1 `post_stock_document(p_document_id uuid, p_idempotency_key uuid, p_initial_payment jsonb default null) -> jsonb`
1. Verify `current_user_is_active()` (`42501` otherwise).
2. Check `idempotency_key` replay (`replayed: true`) or conflict (`23505`).
3. Lock `stock_documents` row `FOR UPDATE`; require `status = 'draft'` and `>= 1` line items.
4. For `sale`: validate line-level discounts (`fixed_vnd` or `percent` 0–100; no document discount), compute `subtotal_amount`, `line_discount_total`, `total_amount`. If `p_initial_payment` leaves balance unpaid/partial, **require `customer_id IS NOT NULL`**.
5. Validate quantity integrality: if `units.is_countable = true AND product_skus.allow_fractional = false`, reject non-integer `entered_quantity` (`entered_quantity <> trunc(entered_quantity)`).
6. Pre-insert missing `inventory_balances` rows and lock in deterministic `ORDER BY sku_id` order (`FOR UPDATE`).
7. Apply WAC / COGS snapshot rules (Section 4), snapshot product name, SKU, unit name, conversion factor, independent selling price, qty, discount, and line total onto `stock_document_items`.
8. Update `inventory_balances` enforcing `quantity_on_hand + delta >= 0` (`INSUFFICIENT_STOCK` on violation) and insert immutable `inventory_ledger` rows.
9. If `p_initial_payment` provided (amount > 0), insert immutable `payments` row inside the same transaction and set `paid_amount` / `payment_status`.
10. Mark `stock_documents.status = 'posted'`, write `audit_logs`, return summary JSONB.

### 5.2 `record_payment(p_document_id uuid, p_amount bigint, p_payment_method text, p_idempotency_key uuid, p_note text default null) -> jsonb`
1. Verify active user, `p_amount > 0`, and `idempotency_key` replay/conflict.
2. Lock linked `stock_documents` row `FOR UPDATE`; reject cancelled/reversed documents.
3. Enforce `paid_amount + p_amount <= total_amount` (prevent overpayment).
4. Insert append-only `payments` row (`payment_kind = 'payment'`, direction `'in'` for `sale` / `'out'` for `receive`).
5. Update `stock_documents.paid_amount` and `payment_status` (`partial` / `paid`).
6. Write `audit_logs` (`before_data`, `after_data`).

### 5.3 `reverse_payment(p_payment_id uuid, p_idempotency_key uuid, p_reason text) -> jsonb`
1. Verify active user and non-empty `p_reason`.
2. Check `idempotency_key` replay/conflict.
3. Lock original `payments` row `FOR UPDATE`; reject if it is already a reversal/refund or if any row already has `reverses_payment_id = p_payment_id` (`DUPLICATE_REFUND`).
4. Insert compensating `payments` row (`payment_kind = 'reversal'`, opposite `direction`, exact same `amount`, `reverses_payment_id = p_payment_id`).
5. If linked to a `stock_documents` row, lock header `FOR UPDATE` and decrement `paid_amount`, recalculating `payment_status` (`unpaid` / `partial`).
6. Write `audit_logs` (`before_data`, `after_data`).

### 5.4 `reverse_stock_document(p_document_id uuid, p_idempotency_key uuid, p_reason text, p_refund_payments boolean default true) -> jsonb`
1. Verify active user and non-empty `p_reason`.
2. Check `idempotency_key` replay/conflict.
3. Lock original `stock_documents` row `FOR UPDATE`; require `status = 'posted'` and `doc_type <> 'reversal'`. Reject double reversal (`reversed_document_id` unique check).
4. **Linked payment accounting**: Query all un-reversed `payments` (`payment_kind = 'payment'` with no compensating `reverses_payment_id` row) linked to `p_document_id`:
   - If `p_refund_payments = true`, insert compensating `refund`/`reversal` rows atomically (enforcing `UNIQUE (reverses_payment_id)` to prevent duplicate refunds) and record exact refunded total.
   - If `p_refund_payments = false` and un-reversed payments exist, **raise `LINKED_PAYMENTS_EXIST`** so users never silently orphan money from a reversed document.
5. Lock affected `inventory_balances` rows ordered by `sku_id`.
6. Create linked reversal `stock_documents` row (`doc_type = 'reversal'`, `status = 'posted'`, `reversed_document_id = p_document_id`).
7. Negate each original `inventory_ledger` row's `quantity_delta` and `value_delta` (still enforcing `quantity_on_hand >= 0`), recompute WAC, and insert compensating ledger rows (`reverses_ledger_id = orig.id`).
8. Mark original document `status = 'reversed'`, write `audit_logs` (`before_data`, `after_data`), and return `{ original_document_id, reversal_document_id, refunded_payment_count, refunded_amount, status: 'reversed', replayed: false }`.

### 5.5 `cancel_draft_document(p_document_id uuid, p_reason text) -> jsonb`
- Locks draft `FOR UPDATE`, sets `status = 'cancelled'`, logs `audit_logs`. Zero ledger/payment impact.

### 5.6 `reconcile_inventory() -> table(sku_id, balance_qty, ledger_qty, qty_discrepancy, balance_value, ledger_value, value_discrepancy)`
- Verifies **both** quantity and inventory-value parity against `inventory_ledger` (`0` rows when healthy).

---

## 6. Ordered Migration Plan (Phase 2 — After Customer Approval & Local Tooling Setup)

1. **`0001_core_helpers_and_audit.sql`**: `set_updated_at()`, `user_profiles` (no role column), `current_user_is_active()`, `audit_logs`, and `log_row_audit()`.
2. **`0002_catalog_units_and_prices.sql`**: `categories`, `units` (`is_countable`), `products`, `product_skus` (`allow_fractional`, no barcode), `sku_unit_conversions` (`numeric(18,6)` factor, independent `selling_price`), base-unit immutability trigger, indexes.
3. **`0003_counterparties_documents_ledger_payments.sql`**: `suppliers`, `customers`, `stock_documents` (credit-sale constraint, no doc-level discount), `stock_document_items` (`numeric(18,3)`, line discount, WAC/COGS snapshots), `inventory_balances` (WAC + value), `inventory_ledger` (cost + value deltas, `UNIQUE (reverses_ledger_id)`), `payments` (`UNIQUE (reverses_payment_id)`), immutability triggers, indexes.
4. **`0004_rls_policies.sql`**: Equal-permission RLS policies for active accounts; default deny for `anon`/deactivated; zero direct client writes on `inventory_balances`, `inventory_ledger`, `payments`, and `audit_logs`.
5. **`0005_inventory_and_payment_rpcs.sql`**: `post_stock_document`, `record_payment`, `reverse_payment`, `reverse_stock_document`, `cancel_draft_document`, `reconcile_inventory`.
6. **`supabase/seed.sql` & `supabase/tests/`**: Non-production fixtures and real PostgreSQL integration/concurrency tests (see [security-review-and-test-plan.md](./security-review-and-test-plan.md)).
