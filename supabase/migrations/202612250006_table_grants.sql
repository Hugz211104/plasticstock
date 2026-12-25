-- =============================================================================
-- PlastiStock Production Migration 0006
-- Explicit least-privilege table grants for authenticated role (RLS enforced)
-- =============================================================================

grant usage on schema public to authenticated;

-- Lock down anon & internal idempotency table explicitly
revoke all on all tables in schema public from anon;
revoke all on public.idempotency_keys from public, anon, authenticated;

-- Append-only / RPC-only tables: SELECT only (zero direct client writes)
grant select on public.audit_logs to authenticated;
grant select on public.inventory_balances to authenticated;
grant select on public.inventory_ledger to authenticated;
grant select on public.payments to authenticated;

-- User profiles: read + update (RLS & guard_user_profile_update enforce ownership/ADMIN)
grant select, update on public.user_profiles to authenticated;

-- Master data: SELECT, INSERT, UPDATE only (no hard DELETE; RLS enforces 3-role RBAC)
grant select, insert, update on public.categories to authenticated;
grant select, insert, update on public.units to authenticated;
grant select, insert, update on public.products to authenticated;
grant select, insert, update on public.product_skus to authenticated;
grant select, insert, update on public.sku_unit_conversions to authenticated;
grant select, insert, update on public.suppliers to authenticated;
grant select, insert, update on public.customers to authenticated;

-- Stock documents & items: draft management via RLS; posted/reversed locked by triggers
grant select, insert, update on public.stock_documents to authenticated;
grant select, insert, update, delete on public.stock_document_items to authenticated;
