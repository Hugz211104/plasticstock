---
name: supabase-postgres
description: >-
  Guides PostgreSQL schema design, Supabase JS v2 integration, SQL migrations, constraints,
  indexes, transactions, RPC functions, and database error handling for PlastiStock.
  Activate when designing tables, writing SQL migrations, tuning queries/indexes, writing
  database RPCs, or wiring typed Supabase client queries.
---

# Supabase & PostgreSQL

Use this skill for database schema engineering, migrations, indexing, transactions, and Supabase client integration. Defer inventory business rules to `inventory-management`, RLS/RBAC/security hardening to `auth-rbac-security`, and production backup/rollout runbooks to `deployment-backup`.

## Mandatory Requirements

### 1. Schema Design & Data Types
- Use `uuid` primary keys with `gen_random_uuid()` (or `bigint generated always as identity` for high-volume append-only sequences where monotonic IDs help).
- Use `timestamptz` (never naive `timestamp`) for all timestamps, defaulting to `now()`.
- Use `numeric(14, 4)` (or exact integer in base micro-units) for quantities and conversion factors—**never** `float`/`double precision` for stock or money.
- Store VND prices/totals as `bigint` (whole đồng) or `numeric(14, 2)` consistently across the schema.
- Prefer `text` + `CHECK` constraints (or lookup tables) over PostgreSQL `ENUM` when values may evolve, because removing/reordering enum labels requires careful migrations.
- Always include `created_at`, `updated_at` (via shared `set_updated_at()` trigger), and actor audit columns (`created_by`) on business tables.

### 2. Foreign Keys & Integrity Constraints
- Enforce referential integrity with explicit `FOREIGN KEY` constraints; default to `ON DELETE RESTRICT` for business entities referenced by documents or ledger rows (never `ON DELETE CASCADE` onto historical transactions).
- Add `CHECK` constraints at the table level for invariants (e.g., `quantity > 0`, `conversion_factor > 0`, `quantity_on_hand >= 0`).
- Use `UNIQUE` constraints (including partial unique indexes for active records or `idempotency_key`) to enforce uniqueness at the DB layer rather than checking in application code.

### 3. SQL Migrations (Local-First Workflow)
- Create every schema change as a timestamped file under `supabase/migrations/` using `supabase migration new <name>` or `supabase db diff -f <name>`.
- **Never** edit an already-applied migration file on shared/production environments; always add a new forward migration.
- **Never** make ad-hoc schema edits directly in the hosted Supabase Studio dashboard—this causes migration drift against `supabase db push`.
- Keep migrations idempotent where appropriate and test from scratch via `supabase db reset` locally before pushing.
- Follow the **expand-and-contract** pattern for breaking changes (add nullable column/new object -> backfill -> switch app code -> tighten constraints/drop legacy column in a later migration).

### 4. Index Optimization
- **Always** index foreign key columns (PostgreSQL does not auto-create indexes on FKs) and columns used in `WHERE`, `JOIN`, `ORDER BY`, or RLS predicates.
- Match composite index column order to query patterns: equality columns first, range/sort columns last (`(sku_id, created_at desc)`).
- Use partial indexes for hot subsets (e.g., `WHERE status = 'draft'` or `WHERE is_active = true`).
- Validate slow queries with `EXPLAIN (ANALYZE, BUFFERS)` before adding speculative indexes; drop unused indexes that slow down writes.

### 5. Transactions & RPC Functions
- Group multi-statement state changes inside PostgreSQL functions (`LANGUAGE plpgsql`), which automatically run inside the caller's transaction boundary.
- Return structured results (table/JSONB) containing canonical IDs, statuses, and timestamps so clients do not need extra round trips.
- Validate preconditions early and fail cleanly with descriptive `RAISE EXCEPTION ... USING ERRCODE = '...'`.
- Always regenerate TypeScript types after schema/RPC changes (`supabase gen types typescript --local > src/types/database.types.ts` or project-configured path).

### 6. Supabase JS v2 Integration & Error Handling
- Initialize a single typed client: `createClient<Database>(url, anonKey)`.
- Never use deprecated `@supabase/auth-helpers-*` packages.
- Every `supabase-js` call returns `{ data, error }` rather than throwing by default. **Always check `error` before reading `data`**, or convert `error` to a typed throw inside query/mutation functions for TanStack Query.
- Inspect `error.code`, `error.message`, `error.details`, and `error.hint` (map known SQLSTATE/custom codes to Vietnamese user messages in one centralized mapper).
- Select explicit columns (`.select('id, sku, name')`) and always paginate list queries (`.range(from, to)` or keyset pagination)—never pull unbounded tables.

## Recommended Practices

- Keep pure SQL/PL/pgSQL formatting consistent: lowercase keywords, snake_case identifiers, explicit schema qualification (`public.`).
- Put repeatable lookup seed data in `supabase/seed.sql` (non-production sample fixtures only).
- Avoid N+1 round trips by using PostgREST embedded joins for read views or dedicated SQL views/RPCs for dashboards and reconciliations.

## References

- [references/sql-conventions.md](./references/sql-conventions.md) — Migration template, safe expand-and-contract steps, PostgREST/PostgreSQL error code mapping, and Supabase CLI quick reference.

## Verification Checklist

- [ ] No `float`/`real`/`double precision` columns used for stock quantities, conversions, or prices.
- [ ] All foreign keys have `ON DELETE RESTRICT` (where history matters) and matching B-tree indexes.
- [ ] Migration runs cleanly from zero via `supabase db reset`.
- [ ] Breaking changes follow expand-and-contract with safe backfill and minimal lock time.
- [ ] RPC functions handle validation cleanly with explicit `ERRCODE` values and typed inputs/outputs.
- [ ] Generated `Database` types are updated and client code checks `{ data, error }` on every request.
