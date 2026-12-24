# Inventory Ledger, Schema Outline & Atomic RPC Reference

> Note: Single physical warehouse baseline (`sku_id` key). Enforce active-account auth & RLS per `auth-rbac-security`.

## 1. Core Domain Tables (Outline)

```sql
create table public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) > 0), -- e.g., 'thung', 'goi', 'cai'
  name text not null,
  precision_scale smallint not null default 0 check (precision_scale between 0 and 4),
  is_active boolean not null default true
);

create table public.product_skus (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete restrict,
  sku_code text not null unique check (length(trim(sku_code)) > 0),
  name text not null,
  attributes jsonb not null default '{}'::jsonb,
  base_unit_id uuid not null references public.units (id) on delete restrict,
  min_stock_level numeric(14, 4) not null default 0 check (min_stock_level >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Per-product conversion factor + independent selling price per unit
create table public.sku_unit_conversions (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.product_skus (id) on delete restrict,
  unit_id uuid not null references public.units (id) on delete restrict,
  factor_to_base numeric(14, 4) not null check (factor_to_base > 0),
  selling_price bigint check (selling_price is null or selling_price >= 0),
  is_purchase_unit boolean not null default false,
  is_sales_unit boolean not null default true,
  is_active boolean not null default true,
  check (not is_sales_unit or selling_price is not null),
  unique (sku_id, unit_id)
);

-- Single-warehouse balance snapshot (updated ONLY by atomic DB RPCs)
create table public.inventory_balances (
  sku_id uuid primary key references public.product_skus (id) on delete restrict,
  quantity_on_hand numeric(14, 4) not null default 0 check (quantity_on_hand >= 0),
  updated_at timestamptz not null default now()
);

-- Append-only ledger
create table public.inventory_ledger (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.stock_documents (id) on delete restrict,
  document_item_id uuid references public.stock_document_items (id) on delete restrict,
  sku_id uuid not null references public.product_skus (id) on delete restrict,
  movement_type text not null check (movement_type in ('receive', 'issue', 'sale', 'adjust', 'reversal')),
  entered_unit_id uuid not null references public.units (id) on delete restrict,
  entered_quantity numeric(14, 4) not null check (entered_quantity <> 0),
  conversion_factor_snapshot numeric(14, 4) not null check (conversion_factor_snapshot > 0),
  quantity_delta numeric(14, 4) not null check (quantity_delta <> 0),
  balance_after numeric(14, 4) not null check (balance_after >= 0),
  reverses_ledger_id bigint references public.inventory_ledger (id) on delete restrict,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now()
);

create index idx_ledger_sku_created on public.inventory_ledger (sku_id, created_at desc);
create index idx_ledger_document_id on public.inventory_ledger (document_id);
```

On `stock_document_items`, snapshot columns populated & locked on post:
- `product_name_snapshot text`
- `sku_code_snapshot text`
- `unit_name_snapshot text`
- `conversion_factor_snapshot numeric(14, 4)`
- `base_quantity numeric(14, 4)`
- `unit_price_snapshot bigint`
- `discount_amount bigint`
- `line_total bigint`

## 2. Atomic, Deadlock-Free, Idempotent `post_stock_document` Pattern

```sql
create or replace function public.post_stock_document(
  p_document_id uuid,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_doc public.stock_documents%rowtype;
  v_existing public.stock_documents%rowtype;
  v_rec record;
  v_new_qty numeric(14, 4);
  v_factor numeric(14, 4);
  v_delta numeric(14, 4);
  v_price bigint;
  v_line_total bigint;
  v_subtotal bigint := 0;
begin
  -- 1. Active authenticated user check (both accounts have equal permissions)
  if not public.current_user_is_active() then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;

  -- 2. Idempotency replay check
  select * into v_existing
  from public.stock_documents
  where idempotency_key = p_idempotency_key;

  if found then
    if v_existing.id <> p_document_id then
      raise exception 'IDEMPOTENCY_KEY_CONFLICT'
        using errcode = '23505', hint = 'Khóa idempotency đã được dùng cho chứng từ khác.';
    end if;
    return jsonb_build_object('document_id', v_existing.id, 'status', v_existing.status, 'replayed', true);
  end if;

  -- 3. Lock document header
  select * into v_doc
  from public.stock_documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'DOCUMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_doc.status <> 'draft' then
    raise exception 'INVALID_DOCUMENT_STATUS'
      using errcode = 'P0001', hint = 'Chỉ chứng từ ở trạng thái nháp mới có thể ghi sổ.';
  end if;

  if not exists (select 1 from public.stock_document_items where document_id = p_document_id) then
    raise exception 'EMPTY_DOCUMENT'
      using errcode = 'P0001', hint = 'Chứng từ chưa có dòng hàng hóa nào.';
  end if;

  -- 4. Pre-insert and lock balance rows in deterministic sku_id order
  insert into public.inventory_balances (sku_id, quantity_on_hand)
  select distinct i.sku_id, 0
  from public.stock_document_items i
  where i.document_id = p_document_id
  order by i.sku_id
  on conflict (sku_id) do nothing;

  perform 1
  from public.inventory_balances b
  join (select distinct sku_id from public.stock_document_items where document_id = p_document_id) s
    on s.sku_id = b.sku_id
  order by b.sku_id
  for update;

  -- 5. Snapshot metadata/prices, update balances, write immutable ledger
  for v_rec in
    select i.*, s.sku_code, s.base_unit_id, p.name as product_name, u.name as unit_name
    from public.stock_document_items i
    join public.product_skus s on s.id = i.sku_id
    join public.products p on p.id = s.product_id
    join public.units u on u.id = i.unit_id
    where i.document_id = p_document_id
    order by i.sku_id, i.id
  loop
    select c.factor_to_base, c.selling_price
      into v_factor, v_price
    from public.sku_unit_conversions c
    where c.sku_id = v_rec.sku_id and c.unit_id = v_rec.unit_id and c.is_active = true;

    if v_factor is null then
      if v_rec.unit_id = v_rec.base_unit_id then
        v_factor := 1;
      else
        raise exception 'MISSING_UNIT_CONVERSION'
          using errcode = 'P0001', hint = pg_catalog.format('Chưa cấu hình quy đổi đơn vị cho mã %s.', v_rec.sku_code);
      end if;
    end if;

    v_delta := case v_doc.doc_type
      when 'receive' then v_rec.entered_quantity * v_factor
      when 'issue'   then -(v_rec.entered_quantity * v_factor)
      when 'sale'    then -(v_rec.entered_quantity * v_factor)
      when 'adjust'  then v_rec.entered_quantity * v_factor
      else null
    end;

    if v_delta is null or v_delta = 0 then
      raise exception 'INVALID_MOVEMENT_DELTA' using errcode = 'P0001';
    end if;

    v_price := coalesce(v_rec.unit_price_snapshot, v_price, 0);
    v_line_total := greatest(0, round(v_rec.entered_quantity * v_price)::bigint - coalesce(v_rec.discount_amount, 0));
    v_subtotal := v_subtotal + v_line_total;

    update public.stock_document_items
    set product_name_snapshot = v_rec.product_name,
        sku_code_snapshot = v_rec.sku_code,
        unit_name_snapshot = v_rec.unit_name,
        conversion_factor_snapshot = v_factor,
        base_quantity = abs(v_delta),
        unit_price_snapshot = v_price,
        line_total = v_line_total
    where id = v_rec.id;

    update public.inventory_balances
    set quantity_on_hand = quantity_on_hand + v_delta,
        updated_at = pg_catalog.now()
    where sku_id = v_rec.sku_id
      and quantity_on_hand + v_delta >= 0
    returning quantity_on_hand into v_new_qty;

    if not found then
      raise exception 'INSUFFICIENT_STOCK'
        using errcode = 'P0001', hint = pg_catalog.format('Không đủ tồn kho cho mã %s.', v_rec.sku_code);
    end if;

    insert into public.inventory_ledger (
      document_id, document_item_id, sku_id, movement_type,
      entered_unit_id, entered_quantity, conversion_factor_snapshot,
      quantity_delta, balance_after, created_by
    ) values (
      p_document_id, v_rec.id, v_rec.sku_id, v_doc.doc_type,
      v_rec.unit_id, v_rec.entered_quantity, v_factor,
      v_delta, v_new_qty, v_actor_id
    );
  end loop;

  -- 6. Mark document posted & write audit log
  update public.stock_documents
  set status = 'posted',
      subtotal_amount = v_subtotal,
      total_amount = greatest(0, v_subtotal - coalesce(discount_amount, 0)),
      idempotency_key = p_idempotency_key,
      posted_by = v_actor_id,
      posted_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where id = p_document_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    v_actor_id,
    'stock_document.post',
    'stock_documents',
    p_document_id::text,
    jsonb_build_object('status', v_doc.status),
    jsonb_build_object('status', 'posted', 'total_amount', greatest(0, v_subtotal - coalesce(v_doc.discount_amount, 0)))
  );

  return jsonb_build_object('document_id', p_document_id, 'status', 'posted', 'replayed', false);
end;
$$;
```

## 3. Reversal Pattern Summary (`reverse_stock_document`)

1. Verify `public.current_user_is_active()` and non-empty `p_reason`.
2. Check `idempotency_key` replay/conflict.
3. Lock original document `FOR UPDATE`; require `status = 'posted'` and `doc_type <> 'reversal'`.
4. Reject double-reversal (`reversed_document_id` unique check).
5. Lock affected `inventory_balances` rows ordered by `sku_id`.
6. Create new `stock_documents` row (`doc_type = 'reversal'`, `status = 'posted'`, `reversed_document_id = original.id`).
7. Apply `-quantity_delta` to `inventory_balances` (still enforcing `>= 0`) and insert compensating `inventory_ledger` rows (`reverses_ledger_id = orig.id`).
8. Mark original document `status = 'reversed'` and append `audit_logs` (`before_data`, `after_data`).

## 4. Reconciliation Query (Must Return 0 Rows)

```sql
select
  coalesce(b.sku_id, l.sku_id) as sku_id,
  coalesce(b.quantity_on_hand, 0) as balance_qty,
  coalesce(l.ledger_sum, 0) as ledger_qty,
  coalesce(b.quantity_on_hand, 0) - coalesce(l.ledger_sum, 0) as discrepancy
from public.inventory_balances b
full outer join (
  select sku_id, sum(quantity_delta) as ledger_sum
  from public.inventory_ledger
  group by sku_id
) l on l.sku_id = b.sku_id
where coalesce(b.quantity_on_hand, 0) <> coalesce(l.ledger_sum, 0);
```
