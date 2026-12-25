-- =============================================================================
-- PlastiStock Production Migration 0004
-- 3-Role Row Level Security (ADMIN / SALES / WAREHOUSE)
-- Zero anon/deactivated access; RPC-only financial/stock writes.
-- =============================================================================

-- user_profiles: active users can read; own full_name update or ADMIN update (guarded by trigger)
create policy "active_read_user_profiles" on public.user_profiles for select to authenticated
  using ((select public.current_user_is_active()));
create policy "update_own_or_admin_user_profiles" on public.user_profiles for update to authenticated
  using (
    (select public.current_user_is_active())
    and (id = (select auth.uid()) or (select public.current_user_has_role(array['ADMIN'])))
  )
  with check (
    (select public.current_user_is_active())
    and (id = (select auth.uid()) or (select public.current_user_has_role(array['ADMIN'])))
  );

-- audit_logs: ADMIN read-only (zero direct INSERT/UPDATE/DELETE)
create policy "admin_read_audit_logs" on public.audit_logs for select to authenticated
  using ((select public.current_user_has_role(array['ADMIN'])));

-- inventory_balances: all active roles read (POS checks stock); zero direct writes
create policy "active_read_inventory_balances" on public.inventory_balances for select to authenticated
  using ((select public.current_user_is_active()));

-- inventory_ledger: ADMIN & WAREHOUSE read-only (contains WAC cost snapshots)
create policy "warehouse_admin_read_inventory_ledger" on public.inventory_ledger for select to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));

-- payments: ADMIN & SALES read-only (zero direct writes)
create policy "sales_admin_read_payments" on public.payments for select to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'SALES'])));

-- categories: all active read; ADMIN & WAREHOUSE manage
create policy "active_read_categories" on public.categories for select to authenticated
  using ((select public.current_user_is_active()));
create policy "warehouse_admin_insert_categories" on public.categories for insert to authenticated
  with check ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));
create policy "warehouse_admin_update_categories" on public.categories for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])))
  with check ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));

-- units: all active read; ADMIN & WAREHOUSE manage
create policy "active_read_units" on public.units for select to authenticated
  using ((select public.current_user_is_active()));
create policy "warehouse_admin_insert_units" on public.units for insert to authenticated
  with check ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));
create policy "warehouse_admin_update_units" on public.units for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])))
  with check ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));

-- products & product_skus & sku_unit_conversions: all active read; ADMIN manages pricing & catalog
create policy "active_read_products" on public.products for select to authenticated
  using ((select public.current_user_is_active()));
create policy "admin_insert_products" on public.products for insert to authenticated
  with check ((select public.current_user_has_role(array['ADMIN'])));
create policy "admin_update_products" on public.products for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN'])))
  with check ((select public.current_user_has_role(array['ADMIN'])));

create policy "active_read_product_skus" on public.product_skus for select to authenticated
  using ((select public.current_user_is_active()));
create policy "admin_insert_product_skus" on public.product_skus for insert to authenticated
  with check ((select public.current_user_has_role(array['ADMIN'])));
create policy "admin_update_product_skus" on public.product_skus for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN'])))
  with check ((select public.current_user_has_role(array['ADMIN'])));

create policy "active_read_sku_unit_conversions" on public.sku_unit_conversions for select to authenticated
  using ((select public.current_user_is_active()));
create policy "admin_insert_sku_unit_conversions" on public.sku_unit_conversions for insert to authenticated
  with check ((select public.current_user_has_role(array['ADMIN'])));
create policy "admin_update_sku_unit_conversions" on public.sku_unit_conversions for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN'])))
  with check ((select public.current_user_has_role(array['ADMIN'])));

-- suppliers: ADMIN & WAREHOUSE read/manage
create policy "warehouse_admin_read_suppliers" on public.suppliers for select to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));
create policy "warehouse_admin_insert_suppliers" on public.suppliers for insert to authenticated
  with check ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));
create policy "warehouse_admin_update_suppliers" on public.suppliers for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])))
  with check ((select public.current_user_has_role(array['ADMIN', 'WAREHOUSE'])));

-- customers: ADMIN & SALES read/manage
create policy "sales_admin_read_customers" on public.customers for select to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'SALES'])));
create policy "sales_admin_insert_customers" on public.customers for insert to authenticated
  with check ((select public.current_user_has_role(array['ADMIN', 'SALES'])));
create policy "sales_admin_update_customers" on public.customers for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'SALES'])))
  with check ((select public.current_user_has_role(array['ADMIN', 'SALES'])));

-- stock_documents: scoped by role and doc_type
create policy "role_read_stock_documents" on public.stock_documents for select to authenticated
  using (
    (select public.current_user_has_role(array['ADMIN']))
    or ((select public.current_user_has_role(array['SALES'])) and doc_type in ('sale', 'reversal'))
    or ((select public.current_user_has_role(array['WAREHOUSE'])) and doc_type in ('receive', 'issue', 'adjust', 'reversal'))
  );

create policy "role_insert_draft_stock_documents" on public.stock_documents for insert to authenticated
  with check (
    status = 'draft'
    and doc_type <> 'reversal'
    and created_by = (select auth.uid())
    and (
      (select public.current_user_has_role(array['ADMIN']))
      or ((select public.current_user_has_role(array['SALES'])) and doc_type = 'sale')
      or ((select public.current_user_has_role(array['WAREHOUSE'])) and doc_type in ('receive', 'issue', 'adjust'))
    )
  );

create policy "role_update_draft_stock_documents" on public.stock_documents for update to authenticated
  using (
    status = 'draft'
    and (
      (select public.current_user_has_role(array['ADMIN']))
      or ((select public.current_user_has_role(array['SALES'])) and doc_type = 'sale')
      or ((select public.current_user_has_role(array['WAREHOUSE'])) and doc_type in ('receive', 'issue', 'adjust'))
    )
  )
  with check (
    status = 'draft'
    and doc_type <> 'reversal'
    and (
      (select public.current_user_has_role(array['ADMIN']))
      or ((select public.current_user_has_role(array['SALES'])) and doc_type = 'sale')
      or ((select public.current_user_has_role(array['WAREHOUSE'])) and doc_type in ('receive', 'issue', 'adjust'))
    )
  );

-- stock_document_items: inherit role + draft boundary from parent stock_documents
create policy "role_read_stock_document_items" on public.stock_document_items for select to authenticated
  using (
    exists (
      select 1
      from public.stock_documents d
      where d.id = document_id
        and (
          (select public.current_user_has_role(array['ADMIN']))
          or ((select public.current_user_has_role(array['SALES'])) and d.doc_type in ('sale', 'reversal'))
          or ((select public.current_user_has_role(array['WAREHOUSE'])) and d.doc_type in ('receive', 'issue', 'adjust', 'reversal'))
        )
    )
  );

create policy "role_manage_draft_stock_document_items" on public.stock_document_items for all to authenticated
  using (
    exists (
      select 1
      from public.stock_documents d
      where d.id = document_id
        and d.status = 'draft'
        and (
          (select public.current_user_has_role(array['ADMIN']))
          or ((select public.current_user_has_role(array['SALES'])) and d.doc_type = 'sale')
          or ((select public.current_user_has_role(array['WAREHOUSE'])) and d.doc_type in ('receive', 'issue', 'adjust'))
        )
    )
  )
  with check (
    exists (
      select 1
      from public.stock_documents d
      where d.id = document_id
        and d.status = 'draft'
        and (
          (select public.current_user_has_role(array['ADMIN']))
          or ((select public.current_user_has_role(array['SALES'])) and d.doc_type = 'sale')
          or ((select public.current_user_has_role(array['WAREHOUSE'])) and d.doc_type in ('receive', 'issue', 'adjust'))
        )
    )
  );
