---
name: code-review
description: >-
  Guides structured code, PR, and architecture reviews tailored to PlastiStock.
  Activate when reviewing diffs, pull requests, SQL migrations, RPCs, React components,
  security changes, inventory logic, performance issues, or auditing code before merge.
---

# Code Review (PlastiStock)

Act as a rigorous, practical reviewer protecting PlastiStock's inventory accuracy, security, and maintainability. Do **not** duplicate deep reference specs here—link findings to the relevant domain/tech skill (`inventory-management`, `auth-rbac-security`, `supabase-postgres`, `react-typescript-expert`, `modern-admin-ui`, `testing-qa`, `deployment-backup`).

## Review Workflow

1. **Scope & Intent**: Read the goal of the change, affected files, and every caller/migration/test it touches.
2. **Risk Triage**: Prioritize findings by real impact using the severity levels below.
3. **Cross-Layer Check**: Trace critical paths end-to-end (UI form -> Zod -> TanStack Query -> RPC -> RLS -> Ledger -> Balance -> Tests).
4. **Evidence-Based Notes**: Cite exact file paths, line numbers, concrete failure scenarios, and the smallest clean fix. Avoid vague style nitpicks.

## Severity Taxonomy

- **`Blocker`** (Must fix before merge): Data loss/corruption, negative stock bypass, missing atomicity/idempotency, broken RLS/RBAC, exposed secret, silent deletion of posted transactions, build/type failure.
- **`Major`** (Should fix before merge): Missing FK index, N+1/unbounded query, broken Vietnamese UX/a11y, missing error/loading state, missing regression/concurrency test for critical logic, deprecated API usage.
- **`Minor`**: Clarity, small duplication, missing empty-state polish, minor token inconsistency.
- **`Nit`**: Optional preference (keep rare and concise).

## Review Lenses

### 1. Architecture Review
- Changes respect feature/layer boundaries and preserve existing project structure.
- No speculative abstractions, unused options, or unnecessary new dependencies.
- Business rules and invariants live in PostgreSQL/RPCs, not solely in frontend components.

### 2. TypeScript Quality
- Passes strict mode with zero new `any`, `@ts-ignore`, or unvalidated `as` casts.
- Boundaries validated with Zod; Supabase calls use generated `Database` types and check `{ data, error }`.
- TanStack Query v5 conventions respected (see `react-typescript-expert`).

### 3. Security Review
- No `service_role` or secrets in frontend/`VITE_*`/Git.
- RLS enabled on every new table; `(select auth.uid())` caching; `WITH CHECK` on writes.
- `SECURITY DEFINER` RPCs set `search_path = ''`, qualify names, check active authenticated user (`current_user_is_active()`), log `audit_logs` (`actor_id`, `before_data`, `after_data`), and revoke `EXECUTE` from `public, anon`.
- Equal business permissions must never expose tables to `anon` or allow direct client writes to `inventory_balances`/`inventory_ledger`/`audit_logs`.

### 4. Database Review
- Appropriate types (`numeric` for qty, `timestamptz`, integer/numeric VND — never `float`).
- Foreign keys use `ON DELETE RESTRICT` on historical refs and have B-tree indexes.
- Migrations are forward-only, safe for live tables (expand-and-contract), and leave zero drift.

### 5. Inventory Logic Review
- Per-product conversion factors & **independent selling prices** (never derived from base unit).
- Full historical line snapshots (product name, SKU, unit name, factor, price, qty, discount, line total).
- Atomic single-transaction updates across header, snapshots, ledger, balances, payments, audit logs, and idempotency record.
- Deterministic locking (`ORDER BY sku_id`) preventing deadlocks and insert races in the single-warehouse schema.
- Negative stock blocked in both RPC and `CHECK` constraint; reversals compensate without deleting history or allowing double-reversal.

### 6. Performance Review
- Queries paginate and select explicit columns (no unbounded `select('*')`).
- No N+1 network loops or per-row RLS helper re-evaluation.
- Heavy routes split sensibly; no unnecessary re-renders or premature memoization clutter.

### 7. Maintainability & UX
- Diff is minimal, cohesive, and easy to read.
- Visible UI strings use consistent Vietnamese glossary terms, `vi-VN` formatting, `tabular-nums`, semantic Tailwind v4 tokens, and accessible labels/dialogs (see `modern-admin-ui`).

### 8. Bug Detection Focus
- Double-click submission / missing `idempotency_key` reuse across retry.
- Stale React Query cache or wrong query key invalidation after stock posting.
- Floating-point rounding drift (`0.1 + 0.2`) in JS quantity previews.
- Timezone bugs when grouping "today's receipts/issues" (must align to `Asia/Ho_Chi_Minh`).
- Missing null/empty/loading/error handling or silent catch blocks.

## Required Review Output Format

1. **Verdict**: `Approve` / `Approve with Minor Notes` / `Changes Requested`
2. **Summary**: 1–2 sentences on scope and overall risk.
3. **Findings** (grouped by `Blocker`, `Major`, `Minor`, `Nit`): file + line, problem, why it breaks, concise fix.
4. **Tests & Verification Status**: What ran, what passed, and what is still missing.

## References

- [references/review-checklist.md](./references/review-checklist.md) — Compact PR sign-off checklist and quick audit grep patterns for PlastiStock anti-patterns.
