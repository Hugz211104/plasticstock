-- =============================================================================
-- DRAFT ONLY — NOT EXECUTED / NOT SYNTAX-VERIFIED AGAINST POSTGRESQL
-- File: docs/database/drafts/0003_counterparties_documents_ledger_payments.sql
-- Depends on: 0001_core_helpers_and_audit.sql, 0002_catalog_units_and_prices.sql
-- Pending Decisions: D-01, D-02, D-03, D-04, D-06
-- =============================================================================

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  phone text,
  address text,
  note text,
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_suppliers_active on public.suppliers (is_active) where is_active = true;
create trigger trg_suppliers_updated_at before update on public.suppliers for each row execute function public.set_updated_at();
create trigger trg_audit_suppliers after insert or update on public.suppliers for each row execute function public.log_row_audit();
alter table public.suppliers enable row level security;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  phone text,
  address text,
  note text,
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_customers_active on public.customers (is_active) where is_active = true;
create trigger trg_customers_updated_at before update on public.customers for each row execute function public.set_updated_at();
create trigger trg_audit_customers after insert or update on public.customers for each row execute function public.log_row_audit();
alter table public.customers enable row level security;

-- Single-warehouse documents (no document-level discount per D-01)
create table public.stock_documents (
  id uuid primary key default gen_random_uuid(),
  doc_number text not null unique check (length(trim(doc_number)) > 0),
  doc_type text not null check (doc_type in ('receive', 'issue', 'sale', 'adjust', 'reversal')),
  status text not null default 'draft' check (status in ('draft', 'posted', 'cancelled', 'reversed')),
  supplier_id uuid references public.suppliers (id) on delete restrict,
  customer_id uuid references public.customers (id) on delete restrict,
  subtotal_amount bigint not null default 0 check (subtotal_amount >= 0),
  line_discount_total bigint not null default 0 check (line_discount_total >= 0),
  total_amount bigint not null default 0 check (total_amount >= 0),
  paid_amount bigint not null default 0 check (paid_amount >= 0),
  payment_status text not null default 'not_applicable'
    check (payment_status in ('not_applicable', 'unpaid', 'partial', 'paid')),
  due_date date,
  note text,
  reason text,
  idempotency_key uuid unique,
  reversed_document_id uuid unique references public.stock_documents (id) on delete restrict,
  created_by uuid not null references auth.users (id) on delete restrict,
  posted_by uuid references auth.users (id) on delete restrict,
  posted_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete restrict,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- D-03: credit sales require a named customer; walk-in allowed only when paid in full
  check (doc_type <> 'sale' or payment_status in ('not_applicable', 'paid') or customer_id is not null),
  check (doc_type = 'reversal' or paid_amount <= total_amount)
);

create index idx_stock_documents_type_status_created on public.stock_documents (doc_type, status, created_at desc);
create index idx_stock_documents_customer_payment on public.stock_documents (customer_id, payment_status);
create index idx_stock_documents_supplier_payment on public.stock_documents (supplier_id, payment_status);
create index idx_stock_documents_created_by on public.stock_documents (created_by);
create trigger trg_stock_documents_updated_at before update on public.stock_documents for each row execute function public.set_updated_at();
alter table public.stock_documents enable row level security;

create table public.stock_document_items (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.stock_documents (id) on delete restrict,
  sku_id uuid not null references public.product_skus (id) on delete restrict,
  unit_id uuid not null references public.units (id) on delete restrict,
  entered_quantity numeric(18, 3) not null check (entered_quantity <> 0),
  -- Immutable historical snapshots populated inside post_stock_document
  product_name_snapshot text,
  sku_code_snapshot text,
  unit_name_snapshot text,
  conversion_factor_snapshot numeric(18, 6) check (conversion_factor_snapshot is null or conversion_factor_snapshot > 0),
  base_quantity numeric(18, 3),
  unit_price_snapshot bigint check (unit_price_snapshot is null or unit_price_snapshot >= 0),
  -- D-01: line-level discount only
  discount_type text not null default 'none' check (discount_type in ('none', 'fixed_vnd', 'percent')),
  discount_value numeric(18, 3) not null default 0 check (discount_value >= 0),
  discount_amount bigint not null default 0 check (discount_amount >= 0),
  line_total bigint not null default 0 check (line_total >= 0),
  -- D-02: COGS snapshots at posting time
  unit_cost_snapshot numeric(18, 4) check (unit_cost_snapshot is null or unit_cost_snapshot >= 0),
  cogs_total_snapshot bigint check (cogs_total_snapshot is null or cogs_total_snapshot >= 0),
  note text,
  check (discount_type <> 'percent' or discount_value <= 100)
);

create index idx_stock_document_items_document_id on public.stock_document_items (document_id);
create index idx_stock_document_items_sku_id on public.stock_document_items (sku_id);
create index idx_stock_document_items_unit_id on public.stock_document_items (unit_id);
alter table public.stock_document_items enable row level security;

-- Single-warehouse balance snapshot + WAC (RPC-only writes)
create table public.inventory_balances (
  sku_id uuid primary key references public.product_skus (id) on delete restrict,
  quantity_on_hand numeric(18, 3) not null default 0 check (quantity_on_hand >= 0),
  average_unit_cost numeric(18, 4) not null default 0 check (average_unit_cost >= 0),
  inventory_value bigint not null default 0 check (inventory_value >= 0),
  updated_at timestamptz not null default now()
);

alter table public.inventory_balances enable row level security;

-- Append-only inventory ledger
create table public.inventory_ledger (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.stock_documents (id) on delete restrict,
  document_item_id uuid references public.stock_document_items (id) on delete restrict,
  sku_id uuid not null references public.product_skus (id) on delete restrict,
  movement_type text not null check (movement_type in ('receive', 'issue', 'sale', 'adjust', 'reversal')),
  entered_unit_id uuid not null references public.units (id) on delete restrict,
  entered_quantity numeric(18, 3) not null check (entered_quantity <> 0),
  conversion_factor_snapshot numeric(18, 6) not null check (conversion_factor_snapshot > 0),
  quantity_delta numeric(18, 3) not null check (quantity_delta <> 0),
  unit_cost_snapshot numeric(18, 4) not null default 0 check (unit_cost_snapshot >= 0),
  value_delta bigint not null default 0,
  balance_after numeric(18, 3) not null check (balance_after >= 0),
  average_cost_after numeric(18, 4) not null default 0 check (average_cost_after >= 0),
  reverses_ledger_id bigint unique references public.inventory_ledger (id) on delete restrict,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now()
);

create index idx_inventory_ledger_sku_created on public.inventory_ledger (sku_id, created_at desc);
create index idx_inventory_ledger_document_id on public.inventory_ledger (document_id);
create index idx_inventory_ledger_created_by on public.inventory_ledger (created_by);
alter table public.inventory_ledger enable row level security;

-- Append-only payment ledger (D-04)
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  document_id uuid references public.stock_documents (id) on delete restrict,
  counterparty_type text not null check (counterparty_type in ('customer', 'supplier', 'walk_in')),
  customer_id uuid references public.customers (id) on delete restrict,
  supplier_id uuid references public.suppliers (id) on delete restrict,
  direction text not null check (direction in ('in', 'out')),
  payment_kind text not null check (payment_kind in ('payment', 'refund', 'reversal')),
  amount bigint not null check (amount > 0),
  payment_method text not null check (length(trim(payment_method)) > 0),
  paid_at timestamptz not null default now(),
  note text,
  idempotency_key uuid not null unique,
  reverses_payment_id uuid unique references public.payments (id) on delete restrict,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  check (
    (counterparty_type = 'customer' and customer_id is not null and supplier_id is null)
    or (counterparty_type = 'supplier' and supplier_id is not null and customer_id is null)
    or (counterparty_type = 'walk_in' and customer_id is null and supplier_id is null)
  )
);

create index idx_payments_document_id on public.payments (document_id);
create index idx_payments_customer_paid_at on public.payments (customer_id, paid_at desc);
create index idx_payments_supplier_paid_at on public.payments (supplier_id, paid_at desc);
create index idx_payments_created_by on public.payments (created_by);
alter table public.payments enable row level security;

-- Immutability guards
create or replace function public.guard_base_unit_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.base_unit_id is distinct from old.base_unit_id then
    if exists (select 1 from public.inventory_ledger where sku_id = old.id) then
      raise exception 'BASE_UNIT_LOCKED'
        using errcode = 'P0001', hint = 'Không thể đổi đơn vị cơ bản sau khi mã hàng đã có lịch sử sổ kho.';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_guard_base_unit_immutable
  before update on public.product_skus
  for each row execute function public.guard_base_unit_immutable();

create or replace function public.guard_stock_document_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.status <> 'draft' then
    raise exception 'DOCUMENT_IMMUTABLE'
      using errcode = 'P0001', hint = 'Không thể xóa chứng từ đã ghi sổ, đã hủy hoặc đã đảo.';
  end if;

  if tg_op = 'UPDATE' and old.status <> 'draft' then
    -- SEM-05: internal reversal guard verifies ALL immutable header columns remain unchanged
    if old.status = 'posted'
       and new.status = 'reversed'
       and current_setting('app.allow_doc_reversal', true) = 'on'
       and new.doc_number is not distinct from old.doc_number
       and new.doc_type is not distinct from old.doc_type
       and new.supplier_id is not distinct from old.supplier_id
       and new.customer_id is not distinct from old.customer_id
       and new.subtotal_amount is not distinct from old.subtotal_amount
       and new.line_discount_total is not distinct from old.line_discount_total
       and new.total_amount is not distinct from old.total_amount
       and new.due_date is not distinct from old.due_date
       and new.note is not distinct from old.note
       and new.reason is not distinct from old.reason
       and new.idempotency_key is not distinct from old.idempotency_key
       and new.reversed_document_id is not distinct from old.reversed_document_id
       and new.created_by is not distinct from old.created_by
       and new.posted_by is not distinct from old.posted_by
       and new.posted_at is not distinct from old.posted_at
       and new.cancelled_by is not distinct from old.cancelled_by
       and new.cancelled_at is not distinct from old.cancelled_at
       and new.cancel_reason is not distinct from old.cancel_reason
       and new.created_at is not distinct from old.created_at then
      return new;
    end if;

    -- SEM-05: internal payment-sync guard allows ONLY paid_amount, payment_status, updated_at
    if current_setting('app.allow_payment_sync', true) = 'on'
       and new.status is not distinct from old.status
       and new.doc_number is not distinct from old.doc_number
       and new.doc_type is not distinct from old.doc_type
       and new.supplier_id is not distinct from old.supplier_id
       and new.customer_id is not distinct from old.customer_id
       and new.subtotal_amount is not distinct from old.subtotal_amount
       and new.line_discount_total is not distinct from old.line_discount_total
       and new.total_amount is not distinct from old.total_amount
       and new.due_date is not distinct from old.due_date
       and new.note is not distinct from old.note
       and new.reason is not distinct from old.reason
       and new.idempotency_key is not distinct from old.idempotency_key
       and new.reversed_document_id is not distinct from old.reversed_document_id
       and new.created_by is not distinct from old.created_by
       and new.posted_by is not distinct from old.posted_by
       and new.posted_at is not distinct from old.posted_at
       and new.cancelled_by is not distinct from old.cancelled_by
       and new.cancelled_at is not distinct from old.cancelled_at
       and new.cancel_reason is not distinct from old.cancel_reason
       and new.created_at is not distinct from old.created_at then
      return new;
    end if;

    raise exception 'DOCUMENT_IMMUTABLE'
      using errcode = 'P0001', hint = 'Chứng từ đã rời trạng thái nháp và không thể chỉnh sửa trực tiếp.';
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_guard_stock_document_immutable
  before update or delete on public.stock_documents
  for each row execute function public.guard_stock_document_immutable();

create or replace function public.guard_stock_document_items_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_doc_id uuid := coalesce(new.document_id, old.document_id);
begin
  select status into v_status from public.stock_documents where id = v_doc_id;
  if v_status is distinct from 'draft' then
    raise exception 'DOCUMENT_ITEMS_IMMUTABLE'
      using errcode = 'P0001', hint = 'Không thể thay đổi dòng hàng hóa khi chứng từ không còn ở trạng thái nháp.';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger trg_guard_stock_document_items_immutable
  before insert or update or delete on public.stock_document_items
  for each row execute function public.guard_stock_document_items_immutable();

-- Lock down SECURITY DEFINER trigger functions from direct RPC execution
revoke all on function public.guard_base_unit_immutable() from public, anon, authenticated;
revoke all on function public.guard_stock_document_immutable() from public, anon, authenticated;
revoke all on function public.guard_stock_document_items_immutable() from public, anon, authenticated;
