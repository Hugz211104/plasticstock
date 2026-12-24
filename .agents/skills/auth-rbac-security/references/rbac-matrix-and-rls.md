# Equal-Permission Access Matrix & RLS Templates

> Supersedes the legacy `OWNER`/`MANAGER`/`STAFF` RBAC matrix. PlastiStock uses **2 active accounts with equal business permissions**, strict RLS, RPC-only inventory/ledger/payment writes, and mandatory audit logging.

## 1. Access Permission Matrix

| Resource / Action | `anon` | Deactivated (`is_active = false`) | Active Account 1 & 2 |
| :--- | :---: | :---: | :---: |
| `categories`, `products`, `product_skus`, `units`, `sku_unit_conversions` | No | No | Read / Create / Update |
| `customers`, `suppliers` | No | No | Read / Create / Update |
| `inventory_balances` | No | No | Read only (**never** direct write) |
| `inventory_ledger` | No | No | Read only (append-only via RPC) |
| `stock_documents` (`draft`) & `stock_document_items` | No | No | Read / Create / Edit |
| `stock_documents` (`posted` / `reversed` / `cancelled`) | No | No | Read only (immutable) |
| `post_stock_document` / `reverse_stock_document` / `cancel_draft_document` | No | No | Execute (atomic RPC + audit) |
| `payments` & `record_payment` RPC | No | No | Read & Execute via RPC |
| `reconcile_inventory` & business reports | No | No | Read / Execute |
| `audit_logs` | No | No | Read only (append-only) |
| `user_profiles` | No | No | Read; update own `full_name` |

## 2. Active-User Helper (`SECURITY DEFINER` + Empty `search_path`)

```sql
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;

create or replace function public.current_user_is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles p
    where p.id = auth.uid()
      and p.is_active = true
  );
$$;

revoke all on function public.current_user_is_active() from public, anon;
grant execute on function public.current_user_is_active() to authenticated;
```

## 3. RLS Policy Templates

```sql
-- Catalog read/write for any active authorized user
create policy "active_users_read_products"
on public.products for select
to authenticated
using ((select public.current_user_is_active()));

create policy "active_users_insert_products"
on public.products for insert
to authenticated
with check ((select public.current_user_is_active()));

create policy "active_users_update_products"
on public.products for update
to authenticated
using ((select public.current_user_is_active()))
with check ((select public.current_user_is_active()));

-- Read-only balances, ledger, and audit logs (zero write policies -> default deny)
create policy "active_users_read_balances"
on public.inventory_balances for select
to authenticated
using ((select public.current_user_is_active()));

create policy "active_users_read_ledger"
on public.inventory_ledger for select
to authenticated
using ((select public.current_user_is_active()));

create policy "active_users_read_audit_logs"
on public.audit_logs for select
to authenticated
using ((select public.current_user_is_active()));
```

## 4. Audit Log Table & Generic Trigger Template

```sql
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete restrict,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index idx_audit_entity_created on public.audit_logs (entity_type, entity_id, created_at desc);
create index idx_audit_actor_created on public.audit_logs (actor_id, created_at desc);

alter table public.audit_logs enable row level security;

create or replace function public.log_row_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    coalesce(new.id::text, old.id::text),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end
  );
  return coalesce(new, old);
end;
$$;
```

Attach `trg_audit_*` (`after insert or update`) to master-data tables (`products`, `product_skus`, `sku_unit_conversions`, `customers`, `suppliers`), while RPCs emit semantic audit actions (`stock_document.post`, `stock_document.reverse`, `payment.record`).

## 5. Minimum Security Verification Cases

- Unauthenticated (`anon`) `SELECT`/`INSERT`/`RPC` returns error or 0 rows across all `public` tables and RPCs.
- Deactivated account (`is_active = false`) is denied immediately by `current_user_is_active()`, RLS, and RPCs.
- Account 1 and Account 2 can perform identical business operations (no asymmetric role lockouts).
- Direct `UPDATE public.inventory_balances SET quantity_on_hand = 999` fails for both accounts.
- Direct `UPDATE`/`DELETE` on `inventory_ledger` and `audit_logs` fails for both accounts.
- `audit_logs.actor_id` accurately reflects whichever account performed the action, with `before_data`/`after_data`.
