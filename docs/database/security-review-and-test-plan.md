# PlastiStock — Security Review Report & Phase 2 Test Plan

> **Scope**: Pre-migration review aligned with [Business Requirements Baseline](../business-requirements.md) and [Database Architecture Proposal](./schema-proposal.md). No tests have been executed against PostgreSQL yet (Supabase CLI and Docker are not yet installed locally).

---

## 1. Security Review Report

| Control Area | Design Status | Verification Requirement (Phase 2) |
| :--- | :--- | :--- |
| **Active account checks** | `READY IN SPEC` | `public.current_user_is_active()` runs `SECURITY DEFINER`, `SET search_path = ''`, verifies `auth.uid()` exists in `user_profiles` with `is_active = true`. Wrapped as `(select public.current_user_is_active())` in all RLS policies. |
| **Anonymous (`anon`) denial** | `READY IN SPEC` | Every `public` table enables RLS with policies scoped `TO authenticated` only. All RPCs run `REVOKE ALL ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;`. |
| **Disabled account denial** | `READY IN SPEC` | Setting `user_profiles.is_active = false` immediately revokes RLS + RPC access even before JWT expiration. `AuthProvider` signs out and clears TanStack Query cache on detection. |
| **Equal application permissions** | `READY IN SPEC` | Both active accounts pass `current_user_is_active()` identically; no `OWNER`/`MANAGER`/`STAFF` asymmetry remains in active specs or frontend route guards. |
| **Protected financial & stock operations** | `READY IN SPEC` | Direct `INSERT`/`UPDATE`/`DELETE` on `inventory_balances`, `inventory_ledger`, `payments`, and `audit_logs` are blocked for **both** accounts. All balance, WAC, COGS, and payment changes flow exclusively through atomic RPCs. |
| **Audit log immutability** | `READY IN SPEC` | `audit_logs` has zero client write policies and records `actor_id`, `action`, `entity_type`, `entity_id`, `created_at`, `before_data`, `after_data`. |
| **Payment reversal integrity** | `READY IN SPEC` | `payments` is append-only; `UNIQUE (reverses_payment_id)` blocks duplicate refunds at the constraint level; `reverse_stock_document` rejects or atomically reverses all linked un-reversed payments inside the same transaction. |
| **No exposed `service_role` credentials** | `VERIFIED (CODE)` | `src/lib/env.ts` validates `VITE_SUPABASE_ANON_KEY` via Zod v4 and explicitly rejects `service_role` or `sb_secret_` prefixes. `.env.local` is gitignored. |

### Open Security Watch-Items for Phase 2
1. **Supabase Auth signup lockdown**: Disable public self-signup in Supabase project Auth settings so only the 2 authorized store accounts can exist.
2. **Account deactivation path**: Because both accounts have equal business permissions, decide whether deactivation of a lost/compromised account is performed strictly via Supabase Dashboard/Admin API (recommended for a 2-account store so neither account can accidentally lock out the other).
3. **Security Advisor check**: Run Supabase Security Advisor immediately after applying migrations `0001`–`0005` in staging/local.

---

## 2. Phase 2 Test Plan (Real Local PostgreSQL / Supabase Required)

> **Status**: `NOT YET EXECUTED` — awaiting Supabase CLI + Docker setup. Never report these as passing until executed against real Postgres.

| # | Test Area | Scenario | Expected Result |
| :--- | :--- | :--- | :--- |
| 1 | **WAC calculations** | Receive 100 items @ 4,000 VND (WAC = 4,000); receive 100 items @ 6,000 VND (WAC = 5,000); sell 50 items; receive 50 items @ 7,000 VND. | Sale snapshots `unit_cost_snapshot = 5,000`, `cogs_total_snapshot = 250,000`. Next receipt updates WAC from remaining 150 @ 5,000 + 50 @ 7,000 = `5,500`. Old sale COGS stays `250,000`. |
| 2 | **Zero-stock WAC clamp** | Sell remaining stock down to `quantity_on_hand = 0` after fractional WAC rounding. | `inventory_balances.quantity_on_hand = 0`, `inventory_value = 0` (no residual penny drift). |
| 3 | **Independent packaging prices** | Configure SKU with `1 thùng = 100 cái` (`500,000 VND`), `1 gói = 10 cái` (`55,000 VND`), `1 cái = 1 cái` (`6,000 VND`). Update `1 cái` price to `7,000 VND`. | Pack (`55,000`) and carton (`500,000`) prices remain unchanged; previously posted sale retains `6,000` snapshot. |
| 4 | **Fractional quantity validation** | Post `1.5` for SKU with `is_countable = true, allow_fractional = false`; post `1.5` for SKU with `allow_fractional = true`. | First raises validation error and rolls back; second succeeds storing exact `numeric(18,3)` `1.500`. |
| 5 | **Credit sales** | Post `sale` with `customer_id = NULL` and `paid_amount < total_amount` (unpaid/partial); post fully paid walk-in sale (`customer_id = NULL`, `paid_amount = total_amount`). | Credit walk-in sale rejected by DB constraint/RPC; fully paid walk-in sale succeeds. |
| 6 | **Partial payments & overpayment** | Post credit sale for `500,000 VND` (named customer); `record_payment(200,000)`; `record_payment(300,000)`; attempt `record_payment(10,000)`. | Status transitions `unpaid` -> `partial` -> `paid`; overpayment rejected. |
| 7 | **Payment reversal** | Reverse a `200,000` payment on a `500,000` paid sale. | Original payment row untouched; compensating `reversal` row inserted; `paid_amount = 300,000`; `payment_status = 'partial'`. |
| 8 | **Sale reversal with linked payments** | Reverse a posted sale that has 2 linked payments (`p_refund_payments = false`, then `true`). | Fails with `LINKED_PAYMENTS_EXIST` when `false`; when `true`, atomically restores stock, reverses ledger value/WAC, creates refund rows for both payments, marks original `reversed`. |
| 9 | **Duplicate refund prevention** | Call `reverse_payment(orig_id)` twice with different `idempotency_key`s (sequentially and in `Promise.all`). | Exactly one reversal succeeds; second fails with `DUPLICATE_REFUND` / `23505` (`UNIQUE (reverses_payment_id)`). |
| 10 | **Audit log attribution** | User 1 edits SKU price; User 2 posts sale and reverses payment. | `audit_logs` records exact `actor_id` (User 1 vs User 2), action, entity ID, timestamp, and accurate `before_data`/`after_data`. Direct `UPDATE`/`DELETE` on `audit_logs` fails. |
| 11 | **Two concurrent users** | User 1 and User 2 run `Promise.all` issuing 7 items each when balance = 10; opposite-order multi-SKU `[A, B]` vs `[B, A]`. | Exactly one over-issue succeeds (balance = `3`, other gets `INSUFFICIENT_STOCK`). Zero deadlocks. `reconcile_inventory()` returns **0 rows** (qty & value). |
| 12 | **Authz & deactivated account** | `anon` queries all tables/RPCs; deactivated account calls `post_stock_document`; active users attempt direct `UPDATE inventory_balances`. | All denied with `42501` / 0 rows. |

---

## 3. Remaining Customer Decisions

Confirm these **6 PROPOSED** items in [docs/business-requirements.md](../business-requirements.md#7-proposed-mvp-defaults-pending-customer-confirmation) before executing Phase 2 migrations:
1. Line-level discounts only (`fixed_vnd` or `percent`), no document-level discount.
2. WAC purchase costing with COGS snapshot at sale posting.
3. Named customer required for unpaid/partial credit sales; walk-in allowed only when paid in full.
4. Append-only payments with atomic refund handling on document reversal and duplicate-refund prevention.
5. Thermal 80mm receipt in MVP; A4 reports secondary.
6. `numeric(18,3)` quantities / `numeric(18,6)` conversion factors; integers enforced unless explicitly flagged `allow_fractional = true`.
7. **Auth ops decision**: Confirm account deactivation is handled via Supabase Admin/Dashboard rather than in-app UI for the 2 equal-permission accounts.

---

## 4. Phase 2 Readiness Assessment

- **Documentation & Architecture**: **READY** (single warehouse, equal-permission RLS, WAC + COGS snapshots, immutable payments, reversal semantics, and test plan fully specified).
- **Frontend Foundation**: **READY** (synced to equal-permission model; typecheck/lint/test/build verified).
- **Environment Blockers** (must resolve before executing Phase 2 SQL migrations & integration tests):
  1. Install **Supabase CLI** and **Docker** locally (or provision a dedicated staging Supabase project).
  2. Obtain customer sign-off on the **6 PROPOSED** defaults above.
  3. Create `.env.local` from `.env.example` and initialize `git init` when ready.
