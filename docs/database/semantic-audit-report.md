# PlastiStock — Semantic SQL & Concurrency Audit Report (V2 Remediated)

> **Scope**: Semantic, concurrency, privilege, and financial-integrity audit **plus V2 draft remediation** of `docs/database/drafts/0001`–`0005`.
> **Strict Boundaries**: **No SQL executed.** **No drafts promoted to `supabase/migrations/`.** **No PostgreSQL runtime validation claimed.** All `D-01`–`D-07` decisions remain `PENDING`. `src/` untouched. Git checkpoint `48ee890` preserved.

---

## Executive Summary

| Finding ID | Severity | Status | Affected File(s) |
| :--- | :--- | :--- | :--- |
| **SEM-01** | Critical | `RESOLVED IN DRAFT` | `0005` (`reverse_payment`, `reverse_stock_document`, `post_stock_document`, `record_payment`) |
| **SEM-02** | Critical | `RESOLVED IN DRAFT` | `0001` (`idempotency_keys`, `claim_idempotency_key`, `complete_idempotency_key`), `0005` |
| **SEM-03** | High | `RESOLVED IN DRAFT` | `0001` (`claim_idempotency_key`), `0005` |
| **SEM-04** | High | `RESOLVED IN DRAFT` | `0005` (`post_stock_document`, `reverse_payment`) |
| **SEM-05** | High | `RESOLVED IN DRAFT` | `0003` (`guard_stock_document_immutable`), `0005` |
| **SEM-06** | Medium | `RESOLVED IN DRAFT` | `0001` (`set_updated_at`) |
| **SEM-07** | Medium | `RESOLVED IN DRAFT` | `0001` (`reversal_doc_seq`), `0005` (`post_stock_document`, `reverse_stock_document`) |
| **SEM-08** | Low | `RESOLVED IN DRAFT` | `0005` (`post_stock_document`, `reverse_stock_document`) |
| **SEM-09** | Low | `PARTIALLY RESOLVED` | `0005` (SQL standardized); `src/lib/errors.ts` update deferred to Phase 2 frontend sync |

---

## 1. Detailed Findings & Remediations

### SEM-01 (Critical) — Global Lock Order & Deadlock Elimination (`RESOLVED IN DRAFT`)
- **Original Risk**: `reverse_payment` locked `payments -> stock_documents`, while `reverse_stock_document` locked `stock_documents -> payments`, creating a guaranteed circular wait (`40P01`) when executed concurrently on the same sale/payment.
- **Remediation**: Enforced strict global lock hierarchy across all transactional RPCs:
  1. `public.stock_documents`
  2. `public.payments` (`ORDER BY id`)
  3. `public.inventory_balances` (`ORDER BY sku_id`)
  4. `public.inventory_ledger` (`INSERT` only)
- **Key Change**: `reverse_payment` now reads immutable `payments.document_id` with a non-locking `SELECT`, locks `stock_documents` (`FOR UPDATE`) **first**, then locks `payments` (`FOR UPDATE`) and re-verifies `v_orig.document_id IS NOT DISTINCT FROM v_doc_id`.
- **Dependencies**: Relies on `payments` being append-only (`document_id` never changes after insert).
- **Validation**: Static lock-order review passed; runtime `Promise.all` deadlock test required (`T-12`).

#### Post-Remediation Lock Acquisition Matrix

| RPC | Tier 1 (`stock_documents`) | Tier 2 (`payments`) | Tier 3 (`inventory_balances`) | Tier 4 (`inventory_ledger`) |
| :--- | :--- | :--- | :--- | :--- |
| `post_stock_document` | `FOR UPDATE` (`p_document_id`) | `INSERT` only (new row) | `ORDER BY sku_id FOR UPDATE` | `INSERT` only |
| `record_payment` | `FOR UPDATE` (`p_document_id`) | `INSERT` only (new row) | — | — |
| `reverse_payment` | `FOR UPDATE` (`v_doc_id`) | `FOR UPDATE` (`p_payment_id`) | — | — |
| `reverse_stock_document` | `FOR UPDATE` (`p_document_id`) | `WHERE document_id = ... ORDER BY id FOR UPDATE` | `ORDER BY sku_id FOR UPDATE` | `INSERT` only |
| `cancel_draft_document` | `FOR UPDATE` (`p_document_id`) | — | — | — |
| `reconcile_inventory` | None (MVCC read) | None | None | None |

---

### SEM-02 (Critical) — Dedicated `public.idempotency_keys` Ledger (`RESOLVED IN DRAFT`)
- **Original Risk**: RPCs checked partial fields (`id`/`reversed_document_id`/`reverses_payment_id`) without verifying `actor_id`, `operation`, canonical payload hash, or returning the full original JSON response on replay.
- **Remediation**: Added `public.idempotency_keys` (`key uuid PK`, `actor_id`, `operation`, `target_id`, `request_hash` via `pg_catalog.sha256` of canonical `jsonb::text`, `response`, `status` `'processing'|'completed'`, `created_at`, `completed_at`), RLS enabled with **zero** direct client policies, plus internal helpers `claim_idempotency_key()` and `complete_idempotency_key()` revoked from `public, anon, authenticated`. All 4 write RPCs now validate full `(actor_id, operation, target_id, request_hash)` parity and replay exact original `response || {"replayed": true}`.
- **Dependencies**: Built-in PostgreSQL 11+ `pg_catalog.sha256` / `convert_to` / `encode` (no extension needed).
- **Runtime Test Required**: Replay match + mismatch matrix across `actor_id`, `operation`, `target_id`, and payload (`T-09`, `T-11`).

---

### SEM-03 (High) — Concurrent Same-Key Race Handling (`RESOLVED IN DRAFT`)
- **Original Risk**: Simultaneous brand-new requests with the same `idempotency_key` raced past `SELECT ... NOT FOUND` and failed with raw `23505` instead of replaying cleanly.
- **Remediation**: `claim_idempotency_key()` uses `INSERT ... ON CONFLICT (key) DO NOTHING` inside a bounded retry loop under PostgreSQL default **`READ COMMITTED`**. If the winning tx commits, the waiting tx reads the committed `'completed'` row and replays it. If the winning tx rolls back, the `'processing'` row rolls back atomically (never leaving a stale/misleading record) and the loop retries once cleanly.
- **Isolation Assumption**: Designed for default `READ COMMITTED`. Under `SERIALIZABLE` / `REPEATABLE READ`, callers must retry `40001`.
- **Runtime Test Required**: Concurrent `Promise.all` same-key post/payment/reversal (`T-11`).

---

### SEM-04 (High) — Strict JSONB Input Validation & Drift Detection (`RESOLVED IN DRAFT`)
- **Original Risk**: Malformed `p_initial_payment->>'amount'` threw raw `22P02`; `reverse_payment` used `greatest(0, paid_amount - amount)`, silently hiding payment-balance drift.
- **Remediation**: `post_stock_document` validates `jsonb_typeof`, integer regex `^[0-9]+$`, and non-blank `method` before casting, raising `INVALID_INITIAL_PAYMENT` (`23514`). `reverse_payment` raises `PAYMENT_BALANCE_DRIFT` (`P0001`) if `v_doc.paid_amount < v_orig.amount` instead of clamping.
- **Runtime Test Required**: Malformed JSONB inputs + synthetic drift guard (`T-07`, `T-13`).

---

### SEM-05 (High) — GUC Hardening (`RESOLVED IN DRAFT`)
- **Original Risk**: `app.allow_doc_reversal` and `app.allow_payment_sync` trigger branches did not assert all immutable header columns remained unchanged, and `0005` did not reset GUCs back to `'off'` after the single guarded `UPDATE`.
- **Remediation**: Both branches in `guard_stock_document_immutable()` (`0003`) now verify `IS NOT DISTINCT FROM` on **every** immutable header column (`doc_number`, `doc_type`, `supplier_id`, `customer_id`, `subtotal_amount`, `line_discount_total`, `total_amount`, `due_date`, `note`, `reason`, `idempotency_key`, `reversed_document_id`, `created_by`, `posted_by`, `posted_at`, `cancelled_by`, `cancelled_at`, `cancel_reason`, `created_at`). Every guarded `UPDATE` in `0005` sets `'on'` immediately before and resets `'off'` immediately after. (Errors automatically roll back the transaction-local `set_config`.)
- **Residual Note**: GUCs are internal operation guards, never authorization. RLS blocks direct updates to `status <> 'draft'` even if direct SQL were ever exposed.
- **Runtime Test Required**: Attempt unauthorized column mutation under GUC guard (`T-14`).

---

### SEM-06 (Medium) — `set_updated_at()` Privilege Lockdown (`RESOLVED IN DRAFT`)
- **Original Risk**: `set_updated_at()` (`0001`) retained PostgreSQL's default `EXECUTE` grant to `PUBLIC`, `anon`, and `authenticated`.
- **Remediation**: Added `revoke all on function public.set_updated_at() from public, anon, authenticated;`. Trigger invocation still succeeds because PostgreSQL checks trigger attachment privileges, not caller RPC execute grants.
- **Runtime Test Required**: Confirm `anon` and `authenticated` cannot invoke any trigger function directly via RPC (`T-15`).

#### Post-Remediation Function Privilege Matrix

| File | Function | Kind | `SECURITY` | `search_path = ''` | `PUBLIC` | `anon` | `authenticated` |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| `0001` | `set_updated_at()` | Trigger | `INVOKER` | Yes | Revoked | Revoked | Revoked |
| `0001` | `current_user_is_active()` | Helper/RLS | `DEFINER` | Yes | Revoked | Revoked | Granted |
| `0001` | `log_row_audit()` | Trigger | `DEFINER` | Yes | Revoked | Revoked | Revoked |
| `0001` | `guard_user_profile_update()` | Trigger | `DEFINER` | Yes | Revoked | Revoked | Revoked |
| `0001` | `claim_idempotency_key(...)` | Internal | `DEFINER` | Yes | Revoked | Revoked | Revoked |
| `0001` | `complete_idempotency_key(...)` | Internal | `DEFINER` | Yes | Revoked | Revoked | Revoked |
| `0003` | `guard_base_unit_immutable()` | Trigger | `DEFINER` | Yes | Revoked | Revoked | Revoked |
| `0003` | `guard_stock_document_immutable()` | Trigger | `DEFINER` | Yes | Revoked | Revoked | Revoked |
| `0003` | `guard_stock_document_items_immutable()` | Trigger | `DEFINER` | Yes | Revoked | Revoked | Revoked |
| `0005` | `post_stock_document(...)` | RPC | `DEFINER` | Yes | Revoked | Revoked | Granted |
| `0005` | `record_payment(...)` | RPC | `DEFINER` | Yes | Revoked | Revoked | Granted |
| `0005` | `reverse_payment(...)` | RPC | `DEFINER` | Yes | Revoked | Revoked | Granted |
| `0005` | `reverse_stock_document(...)` | RPC | `DEFINER` | Yes | Revoked | Revoked | Granted |
| `0005` | `cancel_draft_document(...)` | RPC | `DEFINER` | Yes | Revoked | Revoked | Granted |
| `0005` | `reconcile_inventory()` | RPC | `DEFINER` | Yes | Revoked | Revoked | Granted |

---

### SEM-07 (Medium) — Financial Edge Cases (`RESOLVED IN DRAFT`)
- **Original Risk**: Positive `adjust` at zero stock invented `0 VND` cost; `'REV-' || doc_number` risked collision with manual doc numbers; `payment_status` remained `'unpaid'` when reversing a doc with `p_refund_payments = false` and `0` active payments.
- **Remediation**:
  - Positive `adjust` when `quantity_on_hand = 0` now raises `ADJUST_COST_REQUIRED` (`23514`) unless explicit `unit_cost_snapshot > 0` is supplied (never invents a cost).
  - Created `public.reversal_doc_seq` (revoked from `public, anon, authenticated`); reversal docs use `'REV-' || v_doc.doc_number || '-' || pg_catalog.nextval('public.reversal_doc_seq')::text`.
  - Reversed documents always normalize `paid_amount = 0` and `payment_status = 'not_applicable'`.
- **Runtime Test Required**: Zero-stock positive `adjust` + reversal doc number uniqueness (`T-13`).

---

### SEM-08 (Low) — Redundant Inner `FOR UPDATE` (`RESOLVED IN DRAFT`)
- **Original Risk**: Inner loops re-issued `FOR UPDATE` on `inventory_balances` and `payments` rows already locked deterministically by outer queries.
- **Remediation**: Removed redundant inner `FOR UPDATE` clauses from `post_stock_document` and `reverse_stock_document` item/payment loops after verifying every iterated row belongs to the outer locked set (`ORDER BY sku_id` / `ORDER BY p.id`).

---

### SEM-09 (Low) — Stable Domain Error Codes vs `src/lib/errors.ts` (`PARTIALLY RESOLVED`)
- **SQL Side (`RESOLVED IN DRAFT`)**: Every `RAISE EXCEPTION` in `0005` now emits a stable uppercase domain token + clear Vietnamese `HINT`.
- **Frontend Side (`PENDING PHASE 2`)**: `src/lib/errors.ts` was **intentionally not modified** (outside the allowed boundary of this remediation task). When Phase 2 frontend wiring begins, update `src/lib/errors.ts` to:
  1. Handle `P0002` (`DOCUMENT_NOT_FOUND`, `PAYMENT_NOT_FOUND`).
  2. Read safe `error.hint` or map specific domain tokens under `23505` (`IDEMPOTENCY_KEY_CONFLICT`, `DUPLICATE_REFUND`, `DOCUMENT_ALREADY_REVERSED`), `23514` (`FRACTIONAL_QUANTITY_NOT_ALLOWED`, `CREDIT_CUSTOMER_REQUIRED`, `OVERPAYMENT_NOT_ALLOWED`, `ADJUST_COST_REQUIRED`, `INVALID_INITIAL_PAYMENT`), and `40001` (`IDEMPOTENCY_KEY_IN_PROGRESS`, `IDEMPOTENCY_KEY_CONTENTION`).

| SQLSTATE | Domain Tokens | Vietnamese User Message (`HINT`) |
| :--- | :--- | :--- |
| `42501` | `UNAUTHORIZED` | Tài khoản không có quyền hoặc đã bị vô hiệu hóa. |
| `23505` | `IDEMPOTENCY_KEY_CONFLICT`, `DUPLICATE_REFUND`, `DOCUMENT_ALREADY_REVERSED` | Khóa idempotency xung đột / đã hoàn tiền / đã đảo chứng từ. |
| `23514` | `FRACTIONAL_QUANTITY_NOT_ALLOWED`, `POSITIVE_QUANTITY_REQUIRED`, `INVALID_PURCHASE_UNIT`, `INVALID_SALES_UNIT`, `DISCOUNT_EXCEEDS_LINE`, `ADJUST_COST_REQUIRED`, `INVALID_INITIAL_PAYMENT`, `CREDIT_CUSTOMER_REQUIRED`, `OVERPAYMENT_NOT_ALLOWED`, `REASON_REQUIRED` | Thông báo tiếng Việt chi tiết từ `error.hint`. |
| `40001` | `IDEMPOTENCY_KEY_IN_PROGRESS`, `IDEMPOTENCY_KEY_CONTENTION` | Yêu cầu đang xử lý / xung đột đồng thời, vui lòng thử lại. |
| `P0001` | `INSUFFICIENT_STOCK`, `REVERSAL_VALUE_UNDERFLOW`, `PAYMENT_BALANCE_DRIFT`, `LINKED_PAYMENTS_EXIST`, `CANNOT_REVERSE_REVERSAL`, `INVALID_DOCUMENT_STATUS`, `EMPTY_DOCUMENT`, `MISSING_UNIT_CONVERSION`, `MISSING_SELLING_PRICE` | Thông báo tiếng Việt chi tiết từ `error.hint`. |
| `P0002` | `DOCUMENT_NOT_FOUND`, `PAYMENT_NOT_FOUND` | Không tìm thấy chứng từ / khoản thanh toán yêu cầu. |

---

## Remaining Blockers Before Runtime Verification

1. **Docker Desktop & WSL 2** still unavailable locally — no PostgreSQL parser/engine to verify syntax, RLS, concurrency, or WAC runtime execution.
2. **Customer sign-off** still `PENDING` for **D-01**–**D-07** in [customer-decision-register.md](./customer-decision-register.md).
3. **`SEM-09` frontend wiring**: Update `src/lib/errors.ts` during Phase 2 frontend integration.
