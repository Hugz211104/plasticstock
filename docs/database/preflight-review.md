# PlastiStock — Database Pre-Flight Review

> **Status**: Pre-migration engineering audit of the planned migrations `0001`–`0005` + `seed.sql` + `supabase/tests/`.
> **No SQL migrations have been executed yet.**

---

## 1. Migration Dependency Graph

```text
0001_core_helpers_and_audit.sql
  └─> 0002_catalog_units_and_prices.sql
        └─> 0003_counterparties_documents_ledger_payments.sql
              ├─> 0004_rls_policies.sql
              └─> 0005_inventory_and_payment_rpcs.sql
                    └─> supabase/seed.sql (local dev only)
                          └─> supabase/tests/integration-plan.test.ts
```

Dependencies are strictly acyclic. Every table enables RLS in the migration that creates it (default deny before `0004` adds active-user policies).

---

## 2. Rounding Policy (WAC, `inventory_value`, and COGS Snapshots)

To prevent cumulative rounding drift between `inventory_balances.inventory_value` and `inventory_ledger.value_delta`:

| Field | SQL Type | Exact Rule |
| :--- | :--- | :--- |
| `quantity_on_hand`, `entered_quantity`, `quantity_delta`, `balance_after` | `numeric(18, 3)` | Exact decimal; integer enforced when `units.is_countable = true AND product_skus.allow_fractional = false`. |
| `factor_to_base`, `conversion_factor_snapshot` | `numeric(18, 6)` | Strictly positive (`> 0`). Base unit self-conversion = `1.000000`. |
| `inventory_value`, `value_delta`, `cogs_total_snapshot`, `line_total`, `amount` | `bigint` | **Source of truth** in whole VND (no floating point). |
| `average_unit_cost`, `unit_cost_snapshot` | `numeric(18, 4)` | Derived display/calculation rate: `round(inventory_value::numeric / quantity_on_hand, 4)`. |

### Exact Outflow & Zero-Stock Clamp Rule
1. **Receiving (`receive`)**:
   - `new_qty = current_qty + receive_base_qty`
   - `new_value = current_value + receive_line_total`
   - `new_wac = round(new_value::numeric / new_qty, 4)`
2. **Sale / Issue (`sale`, `issue`)**:
   - If `new_qty = 0` (**full depletion**):
     `cogs_total_snapshot = current_value`, `value_delta = -current_value`, `new_value = 0`, `new_wac = 0` (eliminates residual 1–2 VND rounding drift forever!).
   - Otherwise (partial outflow):
     `cogs_total_snapshot = least(current_value, round(base_qty * current_wac)::bigint)`
     `value_delta = -cogs_total_snapshot`, `new_value = current_value - cogs_total_snapshot`
     `unit_cost_snapshot = current_wac` (rate unchanged on partial outflow).
3. **Reversal (`reversal`)**:
   - Always negate the **exact** `quantity_delta` and `value_delta` recorded on the original `inventory_ledger` row (never recompute from current WAC).
   - Recompute `new_wac = case when new_qty = 0 then 0 else round(new_value::numeric / new_qty, 4) end`.
4. **Reconciliation check**:
   - `SUM(inventory_ledger.quantity_delta) = inventory_balances.quantity_on_hand`
   - `SUM(inventory_ledger.value_delta) = inventory_balances.inventory_value`

---

## 3. Pre-Flight Findings & Fixes Required When Authoring SQL

| # | Area | Finding | Required Implementation Rule |
| :--- | :--- | :--- | :--- |
| 1 | **Header lock trigger vs reversal** | A naive trigger blocking updates when `old.status <> 'draft'` would also block `reverse_stock_document` from changing `status` `'posted' -> 'reversed'`. | Allow the single transition `old.status = 'posted' AND new.status = 'reversed'` **only** when a transaction-local GUC flag (`current_setting('app.allow_doc_reversal', true) = 'on'`) is set inside `reverse_stock_document` (`set_config(..., 'on', true)`), keeping all other fields immutable. |
| 2 | **Line-item snapshot update ordering** | `post_stock_document` updates `stock_document_items` snapshot columns and calculates totals. | Update all `stock_document_items` rows **before** flipping `stock_documents.status` from `'draft'` to `'posted'`. |
| 3 | **Credit-sale CHECK constraint on posting** | `stock_documents` enforces `doc_type <> 'sale' OR payment_status = 'paid' OR customer_id IS NOT NULL`. | Validate this condition explicitly in `post_stock_document` **and** insert any `p_initial_payment` before or in the same `UPDATE` that sets `payment_status` so the `CHECK` constraint passes cleanly. |
| 4 | **`paid_amount <= total_amount` on reversal** | When `reverse_stock_document` refunds linked payments, decrementing `paid_amount` inside the same transaction must keep `paid_amount >= 0`. | Allow `payments` reversal rows to link to the original `document_id` and keep `paid_amount = 0` on reversed docs (or track `refunded_amount` explicitly without negative `paid_amount`). |
| 5 | **Duplicate refund race condition** | Two concurrent `reverse_payment` calls with different `idempotency_key`s could race past a `SELECT` check. | Rely on `UNIQUE (reverses_payment_id)` on `payments` **plus** `SELECT ... FOR UPDATE` on the original payment row; translate `23505` to `DUPLICATE_REFUND`. |
| 6 | **Deadlock ordering across multi-SKU docs** | Simultaneous User 1 (`[A, B]`) and User 2 (`[B, A]`) posting could deadlock. | Pre-insert missing `inventory_balances` rows (`ON CONFLICT DO NOTHING`) and lock with `SELECT ... ORDER BY sku_id FOR UPDATE`. |
| 7 | **`SECURITY DEFINER` hygiene** | Missing `search_path` or default `PUBLIC` execute grants create escalation risk. | Every RPC declares `SECURITY DEFINER`, `SET search_path = ''`, qualifies every object name (`public.`, `pg_catalog.`, `auth.uid()`), checks `public.current_user_is_active()`, and runs `REVOKE ALL ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;`. |
| 8 | **SQL syntax validation** | Local `psql` / Postgres is not installed yet (`docker: NOT FOUND`). | Syntax and constraint execution **must** be validated via `npx.cmd supabase db reset` once Docker Desktop is installed. |

---

## 4. Constraint & Index Pre-Flight Checklist

- [x] Every business FK uses `ON DELETE RESTRICT` (zero `ON DELETE CASCADE` onto historical docs/ledger/payments).
- [x] Every FK column has a matching B-tree index planned.
- [x] Zero `float` / `real` / `double precision` columns anywhere.
- [x] `UNIQUE (reverses_ledger_id)` prevents double ledger reversal.
- [x] `UNIQUE (reverses_payment_id)` prevents duplicate refunds.
- [x] `UNIQUE (reversed_document_id)` prevents double document reversal.
- [x] `UNIQUE (idempotency_key)` on `stock_documents` and `payments`.
- [x] `audit_logs` captures `actor_id`, `action`, `entity_type`, `entity_id`, `created_at`, `before_data`, `after_data`.
- [x] Equal-permission active-account RLS helper (`current_user_is_active()`) verified across all tables; zero direct writes on `inventory_balances`, `inventory_ledger`, `payments`, `audit_logs`.
