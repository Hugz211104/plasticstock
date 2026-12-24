# Static SQL Implementation Drafts (UNEXECUTED)

> [!CAUTION]
> **DO NOT copy or push these files directly to `supabase/migrations/` yet.**
> - Status: **STATIC DRAFT ONLY — NOT syntax-checked or executed against PostgreSQL.**
> - Prerequisites before promoting to `supabase/migrations/`:
>   1. Customer formally approves **D-01**–**D-07** in [../customer-decision-register.md](../customer-decision-register.md).
>   2. Docker Desktop + WSL 2 (or a dedicated staging Supabase project) is ready.
>   3. Run `npx.cmd supabase db reset`, execute all tests in [../test-specifications.md](../test-specifications.md), run Security Advisor, and regenerate `src/types/database.types.ts`.

## Documented Assumptions Mapped to Drafts

| Draft File | Depends On | Key Unresolved Decisions |
| :--- | :--- | :--- |
| `0001_core_helpers_and_audit.sql` | None | **D-07** (account deactivation ops); adds `idempotency_keys`, internal claim/complete helpers, `reversal_doc_seq` |
| `0002_catalog_units_and_prices.sql` | `0001` | **D-06** (`numeric(18,6)` factor, `is_countable`, `allow_fractional`) |
| `0003_counterparties_documents_ledger_payments.sql` | `0001`, `0002` | **D-01**–**D-04**, **D-06**; hardened GUC column checks (`SEM-05`) |
| `0004_rls_policies.sql` | `0001`, `0002`, `0003` | **D-07** (`user_profiles` client update limited to `full_name`) |
| `0005_inventory_and_payment_rpcs.sql` | `0001`–`0004` | **D-01**–**D-04**, **D-06**; V2 remediated (`SEM-01`–`SEM-09`) |

## Static Pre-Flight Notes

- Check every `SECURITY DEFINER` function uses `SET search_path = ''`, qualifies all names (`public.`, `pg_catalog.`, `auth.uid()`), calls `public.current_user_is_active()`, and runs `REVOKE ALL ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;`.
- Verify `stock_documents` header-lock trigger permits `posted -> reversed` **only** when transaction-local `app.allow_doc_reversal = 'on'` is set inside `reverse_stock_document`.
- Verify `post_stock_document` updates `stock_document_items` snapshots **before** updating parent `stock_documents.status = 'posted'`.
- Verify `payments` enforces `UNIQUE (reverses_payment_id)` to prevent duplicate refunds under concurrency.
- Syntax/runtime caveats to verify on first real PostgreSQL run: `numeric` overflow boundaries, exact `round(..., 4)` casting, `stock_documents` `CHECK` ordering with `p_initial_payment`, and `supabase` CLI migration compatibility on `major_version = 15`.

## Static Review Findings & Remediation Status

All 5 originally documented findings **plus 6 bonus audit findings** have been remediated in the drafts (still **unexecuted / not runtime-verified** against PostgreSQL):

| # | Severity | File | Finding | Status | Remediation Summary |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **F-01** | High | `0005` | `reverse_stock_document` silently clamped `inventory_value` via `greatest(0, ...)`, risking `inventory_value <> SUM(value_delta)` drift | `RESOLVED (draft)` | Computes exact `v_rev_value_delta := -v_led.value_delta`; raises `REVERSAL_VALUE_UNDERFLOW` if `< 0`; absorbs positive rounding residual into `v_rev_value_delta` when `v_new_qty = 0` so ledger delta always equals balance change. |
| **F-02** | Medium | `0005` | `reconcile_inventory()` filtered via `WHERE current_user_is_active()` (returning 0 rows to deactivated callers) | `RESOLVED (draft)` | Converted to `LANGUAGE plpgsql` explicitly raising `UNAUTHORIZED` (`42501`) when caller is inactive. |
| **F-03** | Medium | `0005` | `post_stock_document` skipped `is_purchase_unit` / `is_sales_unit` gating | `RESOLVED (draft)` | Enforces `is_purchase_unit = true` on `receive` (`INVALID_PURCHASE_UNIT`) and `is_sales_unit = true` on `sale` (`INVALID_SALES_UNIT`); base-unit fallback limited to `issue`/`adjust`. |
| **F-04** | Low | `0005` | Unqualified `gen_random_uuid()` inside `reverse_stock_document` under `SET search_path = ''` | `RESOLVED (draft)` | Qualified to `pg_catalog.gen_random_uuid()`. |
| **F-05** | Medium | `0005` | `reverse_stock_document` checked linked `payments` existence before locking them | `RESOLVED (draft)` | Added deterministic `SELECT ... FROM public.payments WHERE document_id = p_document_id ORDER BY p.id FOR UPDATE` before the `not p_refund_payments and exists (...)` check. |
| **B-01** | High | `0001`, `0003` | `SECURITY DEFINER` trigger functions missing explicit `REVOKE EXECUTE` | `RESOLVED (draft)` | Revoked `ALL` from `public, anon, authenticated` on all 5 trigger functions (`log_row_audit`, `guard_user_profile_update`, `guard_base_unit_immutable`, `guard_stock_document_immutable`, `guard_stock_document_items_immutable`). |
| **B-02** | High | `0005` | `post_stock_document` coalesced client-supplied `unit_price_snapshot` before `sku_unit_conversions.selling_price` on sales | `RESOLVED (draft)` | Sources `v_unit_price := v_selling_price` authoritatively on `sale` documents (blocks draft price tampering). *(Note: confirm with customer if ad-hoc price overrides should ever be allowed.)* |
| **B-03** | High | `0005` | `record_payment`, `reverse_payment`, and `reverse_stock_document` returned `replayed: true` without verifying `idempotency_key` target match | `RESOLVED (draft)` | Added strict target-match checks raising `IDEMPOTENCY_KEY_CONFLICT` (`23505`) if a key is reused for a different document/payment. |
| **B-04** | Medium | `0005` | `post_stock_document` allowed negative `entered_quantity` on `receive`/`issue`/`sale` | `RESOLVED (draft)` | Enforces `entered_quantity > 0` for `receive`/`issue`/`sale` (`POSITIVE_QUANTITY_REQUIRED`); signed deltas restricted to `adjust`. |
| **B-05** | Medium | `0005` | `post_stock_document` silently ignored `p_initial_payment` on `issue`/`adjust` docs | `RESOLVED (draft)` | Explicitly raises `INVALID_INITIAL_PAYMENT` (`23514`) if provided for non-`sale`/non-`receive` documents. |
| **B-06** | Low | `0004` | `active_update_draft_stock_documents` lacked `doc_type <> 'reversal'` in `WITH CHECK` | `RESOLVED (draft)` | Added `and doc_type <> 'reversal'` to `WITH CHECK`. |

## Remaining Uncertainties (Require Real PostgreSQL + Customer Confirmation)

1. No SQL parser/linter (`sqlfluff`, `pglint`, `pg_format`, or `psql`) is installed locally — full syntax, cast, and constraint validation still requires `npx.cmd supabase db reset` with Docker Desktop or staging PostgreSQL.
2. Confirm with customer on **B-02** (whether ad-hoc sale price overrides should be blocked or audited) and **F-03** (whether receiving should strictly require `is_purchase_unit = true`).
3. Transaction-local GUC guards (`app.allow_doc_reversal`, `app.allow_payment_sync`) now verify all immutable header columns and reset immediately to `'off'`, but remain internal guards rather than authorization.
4. **V2 Semantic Audit complete**: See [../semantic-audit-report.md](../semantic-audit-report.md) (`SEM-01`–`SEM-08` `RESOLVED IN DRAFT`, `SEM-09` `PARTIALLY RESOLVED` pending `src/lib/errors.ts` update in Phase 2).
