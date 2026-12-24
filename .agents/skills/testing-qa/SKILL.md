---
name: testing-qa
description: >-
  Guides automated testing and QA for PlastiStock using Vitest, React Testing Library,
  Playwright, and real PostgreSQL/Supabase integration tests. Activate when writing or running
  unit tests, component tests, E2E flows, inventory calculation tests, concurrent transaction
  tests, RBAC/RLS authorization tests, or regression checks.
---

# Testing & QA

Use this skill to design, write, and verify tests across PlastiStock's test pyramid. Defer domain formulas to `inventory-management` and security policies to `auth-rbac-security`.

## Mandatory Requirements

### 1. Test Pyramid Strategy
- **Unit tests (Vitest)**: Pure calculations, Zod schemas, `vi-VN` formatting helpers, unit conversion edge cases, error code mapping. Fast, zero network.
- **Component tests (Vitest + React Testing Library)**: Forms, validation errors, loading/error/empty states, role-gated buttons, modal confirmation flows.
- **Database integration tests (Local Supabase/Postgres)**: **Mandatory** for inventory RPCs, ledger integrity, constraints, idempotency, concurrency, and RLS/RBAC. Do **not** mock `supabase-js` to "prove" SQL transactions or security policies work.
- **E2E tests (Playwright)**: Critical end-to-end user journeys on real UI (login -> create SKU -> receive stock -> verify balance -> issue stock -> attempt over-issue -> reverse doc -> check mobile viewport).

### 2. React Testing Library Standards
- Query elements the way users find them: `getByRole`, `getByLabelText`, `getByPlaceholderText`, `getByText` (using Vietnamese labels). Avoid brittle CSS/test-id selectors unless no accessible role exists.
- Simulate interactions with `@testing-library/user-event` (`await user.click(...)`, `await user.type(...)`).
- Assert async outcomes with `findBy*` or `waitFor`, never arbitrary `setTimeout` sleeps.

### 3. Mandatory Inventory Calculation, Pricing & Snapshot Tests
- Base unit self-conversion (`factor = 1`).
- **Per-product** packaging conversions (e.g., Product A: `1 thùng = 100 cái`, `1 gói = 10 cái`; Product B: `1 thùng = 50 cái`, `1 gói = 5 cái`).
- **Independent selling prices** per sales unit (e.g., carton `500,000 VND`, pack `55,000 VND`, item `6,000 VND` — assert changing item price never alters pack/carton price).
- **Historical snapshot immutability**: Post a sale, then update product name, conversion factor, and selling price; verify historical `stock_document_items` snapshots and line totals remain unchanged.
- Rejection of zero, negative, or non-integer quantities on discrete units.
- Multi-line documents mixing different entered units for the same SKU.
- Reconciliation query equals **0 mismatched rows** after every posting, adjustment, and reversal scenario.

### 4. Mandatory Concurrent Transaction & Idempotency Tests
- Execute parallel issuing/sale calls (`Promise.all`) against the **same SKU** whose combined total exceeds `quantity_on_hand` (e.g., balance = `10`, two concurrent sales of `7`). Assert:
  - Exactly **one** succeeds and **one** fails with `INSUFFICIENT_STOCK`.
  - Final balance is `3` (never `-4`, never lost update).
  - Ledger sum equals `3`.
- Execute parallel posting of multi-line documents touching the **same SKUs in opposite line order** (`[A, B]` vs `[B, A]`) to confirm deterministic `ORDER BY sku_id` locking prevents deadlocks.
- Replay the exact same `idempotency_key` twice (sequentially and concurrently) and assert stock moves **only once** and the second call returns `replayed: true`.
- Reuse an existing `idempotency_key` with a **different** document ID and assert `IDEMPOTENCY_KEY_CONFLICT`.

### 5. Mandatory Authorization, Equal-Permission & Audit Tests
- Execute test clients under distinct sessions (`anon`, deactivated user, Active Account 1, Active Account 2).
- Verify negative and parity cases:
  - `anon` cannot read/write any table or invoke RPCs.
  - Deactivated user (`is_active = false`) is denied immediately.
  - Active Account 1 and Active Account 2 have **equivalent business permissions** (both can manage catalog/prices/customers/suppliers, post, adjust, record payments, view reports, and reverse eligible posted docs).
  - Neither account can directly `INSERT`/`UPDATE`/`DELETE` `inventory_balances`, `inventory_ledger`, or `audit_logs`.
  - Every material action writes an `audit_logs` entry recording the **actual `actor_id`**, `action`, `entity_type`, `entity_id`, timestamp, and `before_data`/`after_data`.

### 6. Regression Testing & CI Gates
- Every confirmed bug fix must add a minimal regression test reproducing the failure before/with the fix.
- Required pre-merge checks:
  1. `npx tsc --noEmit`
  2. Lint (if configured)
  3. Vitest unit + component suite
  4. DB integration suite (when SQL/RPC/RLS touched)
  5. Playwright smoke/critical flows (on feature/release PRs)
  6. `npm run build`

## Recommended Practices

- Seed isolated per-test data (unique SKU codes/UUIDs) so integration tests do not leak state across runs or fail when run in parallel.
- Test Playwright across both desktop (`1280×800`) and mobile (`390×844`) viewports for core receiving/issuing workflows.
- Capture Playwright traces/screenshots on failure (`trace: 'on-first-retry'`).

## References

- [references/test-patterns.md](./references/test-patterns.md) — Vitest unit test example, RTL Vietnamese form test, concurrent RPC & idempotency integration pattern, RLS negative test matrix, and Playwright critical flow list.

## Verification Checklist

- [ ] Unit tests cover per-product UoM conversions, independent selling prices, and Zod schema validation.
- [ ] Integration tests hit a real local Postgres/Supabase instance (not mocked SQL) and confirm snapshot immutability.
- [ ] Parallel concurrency test verifies no negative stock and no deadlocks.
- [ ] Idempotency replay & key-conflict tests pass.
- [ ] Reconciliation check returns **0** mismatches after test suite execution.
- [ ] Authz tests pass for `anon` denied, deactivated denied, equal permissions for both active accounts, and `audit_logs` attribution.
- [ ] E2E Playwright covers core workflows on desktop and mobile viewports without flaky sleeps.
