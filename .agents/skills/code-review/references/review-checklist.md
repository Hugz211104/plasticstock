# Code Review Sign-Off Checklist & Quick Audit Patterns

## 1. Compact PR Sign-Off Checklist

### Blockers
- [ ] No exposed `service_role`, tokens, or secrets in client code / `VITE_*` / commits.
- [ ] No direct frontend `INSERT`/`UPDATE`/`DELETE` on `inventory_balances` or `inventory_ledger`.
- [ ] No `DELETE` or silent mutation of `posted` stock documents or ledger rows.
- [ ] All stock mutations execute atomically inside a DB RPC with `idempotency_key` and deterministic `FOR UPDATE` locking.
- [ ] Negative stock prevented in both RPC logic and DB `CHECK (quantity_on_hand >= 0)`.
- [ ] RLS enabled on every new `public` table; `SECURITY DEFINER` sets `search_path = ''`, verifies `current_user_is_active()`, records `audit_logs` (`actor_id`, `before_data`/`after_data`), and revokes `EXECUTE` from `public, anon`.
- [ ] `npx tsc --noEmit` and `npm run build` succeed.

### Major
- [ ] Foreign keys use `ON DELETE RESTRICT` where history exists and have indexes.
- [ ] Exact `numeric` types used (zero `float`/`double precision` for quantities or money).
- [ ] Independent selling prices configured per unit (never derived from base unit); full historical snapshots saved on `stock_document_items`.
- [ ] All Supabase calls check `error` before reading `data` and map errors safely.
- [ ] Critical inventory/RBAC changes include automated unit, integration (real DB), or concurrency tests.
- [ ] No deprecated APIs (`cacheTime`, `isInitialLoading`, `useQuery` `onSuccess`, `getSession()` for authz, `@supabase/auth-helpers-*`, `wrangler pages publish`).
- [ ] Queries select explicit columns and paginate large lists.

### Minor / UX
- [ ] Visible UI copy is consistent Vietnamese matching `modern-admin-ui` glossary; numbers/dates use `vi-VN` (`Asia/Ho_Chi_Minh`).
- [ ] Loading, error (with retry), and empty states handled cleanly.
- [ ] Mobile viewport (`390px`) has no horizontal overflow and touch targets `>= 44px`.
- [ ] No unused imports, dead code, unnecessary dependencies, or unrelated refactors.

## 2. Quick Anti-Pattern Search Checks

Scan diffs or repo files for these common PlastiStock hazards:

| Pattern to Search | Why It Is Suspicious |
| :--- | :--- |
| `service_role` / `SUPABASE_SERVICE_ROLE` | Secret credential potentially exposed in client/repo |
| `.from('inventory_balances').update` / `.insert` / `.upsert` / `.delete` | Frontend bypassing atomic stock RPCs |
| `.from('inventory_ledger').update` / `.delete` | Attempt to mutate immutable ledger |
| `getSession()` | Unverified client session used for authorization |
| `security definer` without `set search_path = ''` | Schema-spoofing vulnerability |
| `cacheTime` / `isInitialLoading` | Removed TanStack Query v4 APIs |
| `@supabase/auth-helpers` | Deprecated Supabase helper package |
| `dangerouslySetInnerHTML` | XSS risk unless strictly sanitized |
| `: any` / `as any` / `@ts-ignore` | Strict TypeScript bypass |
| `wrangler pages publish` | Deprecated Wrangler command (use `wrangler pages deploy`) |
| `float` / `double precision` / `real` in `supabase/migrations/` | Precision drift risk in stock/money |
| `on delete cascade` on document/ledger FKs | Risk of silently wiping historical transactions |
