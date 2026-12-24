-- =============================================================================
-- DRAFT ONLY — NOT EXECUTED / NOT SYNTAX-VERIFIED AGAINST POSTGRESQL
-- File: docs/database/drafts/0004_rls_policies.sql
-- Depends on: 0001, 0002, 0003
-- Equal-permission model: zero anon/deactivated access; RPC-only financial/stock writes
-- =============================================================================

-- user_profiles (D-07: clients may update only own full_name; is_active guarded by trigger)
create policy "active_read_user_profiles" on public.user_profiles for select to authenticated
  using ((select public.current_user_is_active()));
create policy "active_update_own_profile" on public.user_profiles for update to authenticated
  using (id = (select auth.uid()) and (select public.current_user_is_active()))
  with check (id = (select auth.uid()) and (select public.current_user_is_active()));

-- Read-only append-only system tables (zero direct INSERT/UPDATE/DELETE policies)
create policy "active_read_audit_logs" on public.audit_logs for select to authenticated
  using ((select public.current_user_is_active()));
create policy "active_read_inventory_balances" on public.inventory_balances for select to authenticated
  using ((select public.current_user_is_active()));
create policy "active_read_inventory_ledger" on public.inventory_ledger for select to authenticated
  using ((select public.current_user_is_active()));
create policy "active_read_payments" on public.payments for select to authenticated
  using ((select public.current_user_is_active()));

-- Master data tables (equal read/create/update; no hard delete policies)
create policy "active_read_categories" on public.categories for select to authenticated using ((select public.current_user_is_active()));
create policy "active_insert_categories" on public.categories for insert to authenticated with check ((select public.current_user_is_active()));
create policy "active_update_categories" on public.categories for update to authenticated using ((select public.current_user_is_active())) with check ((select public.current_user_is_active()));

create policy "active_read_units" on public.units for select to authenticated using ((select public.current_user_is_active()));
create policy "active_insert_units" on public.units for insert to authenticated with check ((select public.current_user_is_active()));
create policy "active_update_units" on public.units for update to authenticated using ((select public.current_user_is_active())) with check ((select public.current_user_is_active()));

create policy "active_read_products" on public.products for select to authenticated using ((select public.current_user_is_active()));
create policy "active_insert_products" on public.products for insert to authenticated with check ((select public.current_user_is_active()));
create policy "active_update_products" on public.products for update to authenticated using ((select public.current_user_is_active())) with check ((select public.current_user_is_active()));

create policy "active_read_product_skus" on public.product_skus for select to authenticated using ((select public.current_user_is_active()));
create policy "active_insert_product_skus" on public.product_skus for insert to authenticated with check ((select public.current_user_is_active()));
create policy "active_update_product_skus" on public.product_skus for update to authenticated using ((select public.current_user_is_active())) with check ((select public.current_user_is_active()));

create policy "active_read_sku_unit_conversions" on public.sku_unit_conversions for select to authenticated using ((select public.current_user_is_active()));
create policy "active_insert_sku_unit_conversions" on public.sku_unit_conversions for insert to authenticated with check ((select public.current_user_is_active()));
create policy "active_update_sku_unit_conversions" on public.sku_unit_conversions for update to authenticated using ((select public.current_user_is_active())) with check ((select public.current_user_is_active()));

create policy "active_read_suppliers" on public.suppliers for select to authenticated using ((select public.current_user_is_active()));
create policy "active_insert_suppliers" on public.suppliers for insert to authenticated with check ((select public.current_user_is_active()));
create policy "active_update_suppliers" on public.suppliers for update to authenticated using ((select public.current_user_is_active())) with check ((select public.current_user_is_active()));

create policy "active_read_customers" on public.customers for select to authenticated using ((select public.current_user_is_active()));
create policy "active_insert_customers" on public.customers for insert to authenticated with check ((select public.current_user_is_active()));
create policy "active_update_customers" on public.customers for update to authenticated using ((select public.current_user_is_active())) with check ((select public.current_user_is_active()));

-- Draft documents & items (posted/reversed/cancelled locked by both RLS and triggers)
create policy "active_read_stock_documents" on public.stock_documents for select to authenticated
  using ((select public.current_user_is_active()));
create policy "active_insert_draft_stock_documents" on public.stock_documents for insert to authenticated
  with check ((select public.current_user_is_active()) and status = 'draft' and doc_type <> 'reversal' and created_by = (select auth.uid()));
create policy "active_update_draft_stock_documents" on public.stock_documents for update to authenticated
  using ((select public.current_user_is_active()) and status = 'draft')
  with check ((select public.current_user_is_active()) and status = 'draft' and doc_type <> 'reversal');

create policy "active_read_stock_document_items" on public.stock_document_items for select to authenticated
  using ((select public.current_user_is_active()));
create policy "active_manage_draft_stock_document_items" on public.stock_document_items for all to authenticated
  using (
    (select public.current_user_is_active())
    and exists (select 1 from public.stock_documents d where d.id = document_id and d.status = 'draft')
  )
  with check (
    (select public.current_user_is_active())
    and exists (select 1 from public.stock_documents d where d.id = document_id and d.status = 'draft')
  );
