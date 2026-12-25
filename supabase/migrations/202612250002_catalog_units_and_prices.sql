-- =============================================================================
-- PlastiStock Production Migration 0002
-- Catalog, units, product SKUs, per-product conversions & independent selling prices.
-- =============================================================================

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_categories_active on public.categories (is_active) where is_active = true;
create trigger trg_categories_updated_at before update on public.categories for each row execute function public.set_updated_at();
create trigger trg_audit_categories after insert or update on public.categories for each row execute function public.log_row_audit();
alter table public.categories enable row level security;

create table public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  is_countable boolean not null default true,
  is_active boolean not null default true
);

alter table public.units enable row level security;

-- Seed default plastic-store packaging units (idempotent)
insert into public.units (code, name, is_countable, is_active) values
  ('CAI', 'Cái', true, true),
  ('LOC', 'Lốc', true, true),
  ('THUNG', 'Thùng', true, true),
  ('BICH', 'Bịch', true, true),
  ('KG', 'Kg', false, true)
on conflict (code) do nothing;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories (id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_products_category_id on public.products (category_id);
create index idx_products_active on public.products (is_active) where is_active = true;
create trigger trg_products_updated_at before update on public.products for each row execute function public.set_updated_at();
create trigger trg_audit_products after insert or update on public.products for each row execute function public.log_row_audit();
alter table public.products enable row level security;

create table public.product_skus (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete restrict,
  sku_code text not null unique check (length(trim(sku_code)) > 0),
  name text not null check (length(trim(name)) > 0),
  attributes jsonb not null default '{}'::jsonb,
  base_unit_id uuid not null references public.units (id) on delete restrict,
  allow_fractional boolean not null default false,
  min_stock_level numeric(18, 3) not null default 0 check (min_stock_level >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_product_skus_product_id on public.product_skus (product_id);
create index idx_product_skus_base_unit_id on public.product_skus (base_unit_id);
create index idx_product_skus_active on public.product_skus (is_active) where is_active = true;
create trigger trg_product_skus_updated_at before update on public.product_skus for each row execute function public.set_updated_at();
create trigger trg_audit_product_skus after insert or update on public.product_skus for each row execute function public.log_row_audit();
alter table public.product_skus enable row level security;

create table public.sku_unit_conversions (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.product_skus (id) on delete restrict,
  unit_id uuid not null references public.units (id) on delete restrict,
  factor_to_base numeric(18, 6) not null check (factor_to_base > 0),
  selling_price bigint check (selling_price is null or selling_price >= 0),
  is_purchase_unit boolean not null default false,
  is_sales_unit boolean not null default true,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  check (not is_sales_unit or selling_price is not null),
  unique (sku_id, unit_id)
);

create index idx_sku_unit_conversions_sku_id on public.sku_unit_conversions (sku_id);
create index idx_sku_unit_conversions_unit_id on public.sku_unit_conversions (unit_id);
create trigger trg_sku_unit_conversions_updated_at before update on public.sku_unit_conversions for each row execute function public.set_updated_at();
create trigger trg_audit_sku_unit_conversions after insert or update on public.sku_unit_conversions for each row execute function public.log_row_audit();
alter table public.sku_unit_conversions enable row level security;
