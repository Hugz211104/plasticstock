# SQL & Supabase Conventions Reference

## 1. Migration Template

```sql
-- supabase/migrations/YYYYMMDDHHMMSS_example_table.sql

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  phone text,
  address text,
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_suppliers_is_active on public.suppliers (is_active) where is_active = true;

create trigger trg_suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

-- Enable RLS immediately in the same migration (define policies per auth-rbac-security)
alter table public.suppliers enable row level security;
```

Shared timestamp trigger:

```sql
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;
```

## 2. Error Code Mapping (`supabase-js` -> UI)

| Code | Origin | Typical Meaning | Recommended UX Mapping |
| :--- | :--- | :--- | :--- |
| `23505` | Postgres | Unique constraint violation | Duplicate SKU/code or idempotency replay |
| `23503` | Postgres | Foreign key violation | Referenced record missing or still in use |
| `23514` | Postgres | `CHECK` constraint violation | Invalid quantity/conversion or negative stock |
| `22P02` | Postgres | Invalid input syntax (e.g., bad UUID) | Invalid form parameter |
| `42501` | Postgres | Insufficient privilege / RLS denial | "Bạn không có quyền thực hiện thao tác này." |
| `P0001` | PL/pgSQL | Custom `RAISE EXCEPTION` | Match explicit `HINT`/error code token (e.g., `INSUFFICIENT_STOCK`) |
| `PGRST116` | PostgREST | `.single()` returned 0 or >1 rows | Record not found / ambiguous query |

Client RPC error wrapper pattern:

```ts
import type { PostgrestError } from '@supabase/supabase-js';

export function formatDbError(error: PostgrestError): string {
  switch (error.code) {
    case '23505':
      return 'Mã hoặc dữ liệu này đã tồn tại trong hệ thống.';
    case '23503':
      return 'Dữ liệu đang được liên kết, không thể xóa hoặc thay đổi.';
    case '23514':
      return 'Dữ liệu không hợp lệ hoặc vi phạm ràng buộc tồn kho.';
    case '42501':
      return 'Bạn không có quyền thực hiện thao tác này.';
    default:
      return error.hint ?? 'Đã xảy ra lỗi cơ sở dữ liệu. Vui lòng thử lại.';
  }
}
```

(Log full `{ code, message, details, hint }` to error telemetry/dev console—never display raw SQL to end users.)

## 3. Safe Expand-and-Contract Migration Checklist

For high-risk schema changes on tables with live data:
1. **Expand**: Add new columns as `NULL` (or with a non-rewriting constant `DEFAULT` in PG 11+).
2. **Dual-write / Backfill**: Backfill existing rows in batches if table is large to avoid long locks and bloat.
3. **Switch**: Deploy app/RPC code reading and writing the new shape.
4. **Contract**: Add `NOT NULL` / drop obsolete columns in a subsequent migration after confirming zero traffic uses them.
5. **Indexes on large tables**: Use `CREATE INDEX CONCURRENTLY` outside a transaction block when tables are large in production (note: Supabase migration runner wraps statements carefully—verify transaction compatibility before running concurrent DDL).

## 4. Supabase CLI Command Reference

```bash
supabase start                                # Start local Docker stack
supabase migration new <name>                 # Create blank timestamped migration
supabase db diff -f <name>                    # Generate migration from local schema diff
supabase db reset                             # Rebuild local DB + apply migrations + seed.sql
supabase db pull --remote                     # Reconcile drift from remote schema
supabase db push                              # Apply unapplied local migrations to linked remote
supabase gen types typescript --local > src/types/database.types.ts
```
