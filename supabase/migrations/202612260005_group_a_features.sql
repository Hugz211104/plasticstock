-- =============================================================================
-- PlastiStock Production Migration 0011 (202612260005)
-- Group A Enterprise Retail/Wholesale Features:
--   1. VietQR bank settings on public.store_settings
--   2. Customer pricing tiers (customer_group on customers; wholesale_price & cafe_price on sku_unit_conversions)
--   3. Partial Customer Returns (sale_return) & Supplier Returns (supplier_return) with atomic RPCs
--   4. Operating Cashbook (cashbook_entries) & End-of-Day Cash Shift Closures (cash_shift_closures)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) VietQR bank settings on store_settings
-- -----------------------------------------------------------------------------
alter table public.store_settings
  add column if not exists bank_code text,
  add column if not exists bank_account_no text,
  add column if not exists bank_account_name text;

-- -----------------------------------------------------------------------------
-- 2) Customer group & tier pricing
-- -----------------------------------------------------------------------------
alter table public.customers
  add column if not exists customer_group text not null default 'retail'
    check (customer_group in ('retail', 'wholesale', 'cafe', 'vip'));

alter table public.sku_unit_conversions
  add column if not exists wholesale_price bigint check (wholesale_price is null or wholesale_price >= 0),
  add column if not exists cafe_price bigint check (cafe_price is null or cafe_price >= 0);

-- -----------------------------------------------------------------------------
-- 3) Extend stock_documents & inventory_ledger for sale_return & supplier_return
-- -----------------------------------------------------------------------------
alter table public.stock_documents
  add column if not exists parent_document_id uuid references public.stock_documents (id) on delete restrict;

create index if not exists idx_stock_documents_parent_id
  on public.stock_documents (parent_document_id)
  where parent_document_id is not null;

-- Drop & recreate doc_type / movement_type check constraints safely
alter table public.stock_documents
  drop constraint if exists stock_documents_doc_type_check;

alter table public.inventory_ledger
  drop constraint if exists inventory_ledger_movement_type_check;

alter table public.stock_documents
  add constraint stock_documents_doc_type_check
  check (doc_type in ('receive', 'issue', 'sale', 'adjust', 'reversal', 'sale_return', 'supplier_return'));

alter table public.inventory_ledger
  add constraint inventory_ledger_movement_type_check
  check (movement_type in ('receive', 'issue', 'sale', 'adjust', 'reversal', 'sale_return', 'supplier_return'));

-- Update RLS on stock_documents so SALES can read sale_return and WAREHOUSE can read supplier_return
drop policy if exists "role_read_stock_documents" on public.stock_documents;
create policy "role_read_stock_documents" on public.stock_documents for select to authenticated
  using (
    (select public.current_user_has_role(array['ADMIN']))
    or ((select public.current_user_has_role(array['SALES'])) and doc_type in ('sale', 'sale_return', 'reversal'))
    or ((select public.current_user_has_role(array['WAREHOUSE'])) and doc_type in ('receive', 'issue', 'adjust', 'supplier_return', 'reversal'))
  );

-- Update post_stock_document to apply customer_group tier pricing on sales
create or replace function public.post_stock_document(
  p_document_id uuid,
  p_idempotency_key uuid,
  p_initial_payment jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_req_hash text;
  v_replay jsonb;
  v_response jsonb;
  v_doc public.stock_documents%rowtype;
  v_bal public.inventory_balances%rowtype;
  v_rec record;
  v_customer_group text := 'retail';
  v_factor numeric(18, 6);
  v_selling_price bigint;
  v_wholesale_price bigint;
  v_cafe_price bigint;
  v_is_purchase_unit boolean;
  v_is_sales_unit boolean;
  v_unit_price bigint;
  v_gross bigint;
  v_disc_amt bigint;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_discount_total bigint := 0;
  v_total bigint := 0;
  v_delta numeric(18, 3);
  v_new_qty numeric(18, 3);
  v_value_delta bigint;
  v_new_value bigint;
  v_new_wac numeric(18, 4);
  v_unit_cost_snap numeric(18, 4);
  v_cogs_total bigint;
  v_init_amt bigint := 0;
  v_init_method text := 'cash';
  v_amt_text text;
  v_pay_status text := 'not_applicable';
  v_counterparty text;
begin
  v_actor_role := public.current_user_role();
  if v_actor_role is null then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Tài khoản không có quyền hoặc đã bị vô hiệu hóa.';
  end if;

  if p_initial_payment is not null then
    if pg_catalog.jsonb_typeof(p_initial_payment) <> 'object' then
      raise exception 'INVALID_INITIAL_PAYMENT'
        using errcode = '23514', hint = 'Dữ liệu thanh toán ban đầu phải là JSON object hợp lệ.';
    end if;

    if p_initial_payment ? 'amount' then
      if pg_catalog.jsonb_typeof(p_initial_payment->'amount') <> 'number' then
        raise exception 'INVALID_INITIAL_PAYMENT'
          using errcode = '23514', hint = 'Số tiền thanh toán ban đầu phải là số nguyên hợp lệ.';
      end if;
      v_amt_text := p_initial_payment->>'amount';
      if v_amt_text !~ '^[0-9]+$' then
        raise exception 'INVALID_INITIAL_PAYMENT'
          using errcode = '23514', hint = 'Số tiền thanh toán ban đầu phải là số nguyên VND không âm.';
      end if;
      v_init_amt := v_amt_text::bigint;
    end if;

    if p_initial_payment ? 'method' then
      if pg_catalog.jsonb_typeof(p_initial_payment->'method') <> 'string'
         or length(trim(p_initial_payment->>'method')) = 0 then
        raise exception 'INVALID_INITIAL_PAYMENT'
          using errcode = '23514', hint = 'Phương thức thanh toán ban đầu không hợp lệ.';
      end if;
      v_init_method := trim(p_initial_payment->>'method');
    end if;
  end if;

  v_req_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        jsonb_build_object(
          'document_id', p_document_id,
          'initial_payment', jsonb_build_object('amount', v_init_amt, 'method', v_init_method, 'provided', p_initial_payment is not null)
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  v_replay := public.claim_idempotency_key(p_idempotency_key, v_actor_id, 'post_stock_document', p_document_id, v_req_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  -- Lock Tier 1: stock_documents
  select * into v_doc from public.stock_documents where id = p_document_id for update;
  if not found then
    raise exception 'DOCUMENT_NOT_FOUND'
      using errcode = 'P0002', hint = 'Không tìm thấy chứng từ yêu cầu.';
  end if;

  if v_doc.doc_type = 'sale' and v_actor_role not in ('ADMIN', 'SALES') then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên hoặc Nhân viên bán hàng được ghi sổ đơn bán.';
  end if;
  if v_doc.doc_type in ('receive', 'issue', 'adjust') and v_actor_role not in ('ADMIN', 'WAREHOUSE') then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên hoặc Nhân viên kho được ghi sổ phiếu nhập/xuất/điều chỉnh.';
  end if;

  if v_doc.status <> 'draft' or v_doc.doc_type in ('reversal', 'sale_return', 'supplier_return') then
    raise exception 'INVALID_DOCUMENT_STATUS'
      using errcode = 'P0001', hint = 'Chỉ chứng từ ở trạng thái nháp mới có thể ghi sổ.';
  end if;
  if v_doc.doc_type = 'adjust' and length(trim(coalesce(v_doc.reason, ''))) = 0 then
    raise exception 'ADJUST_REASON_REQUIRED'
      using errcode = 'P0001', hint = 'Phiếu điều chỉnh bắt buộc phải có lý do.';
  end if;
  if v_doc.doc_type not in ('sale', 'receive') and p_initial_payment is not null then
    raise exception 'INVALID_INITIAL_PAYMENT'
      using errcode = '23514', hint = 'Chỉ phiếu bán hàng hoặc phiếu nhập mới nhận thanh toán ban đầu.';
  end if;
  if not exists (select 1 from public.stock_document_items where document_id = p_document_id) then
    raise exception 'EMPTY_DOCUMENT'
      using errcode = 'P0001', hint = 'Chứng từ chưa có dòng hàng hóa nào.';
  end if;

  -- Resolve customer pricing group if customer is linked
  if v_doc.doc_type = 'sale' and v_doc.customer_id is not null then
    select coalesce(c.customer_group, 'retail') into v_customer_group
    from public.customers c
    where c.id = v_doc.customer_id;
  end if;

  -- Lock Tier 3: pre-insert & deterministically lock inventory_balances (ORDER BY sku_id)
  insert into public.inventory_balances (sku_id, quantity_on_hand, average_unit_cost, inventory_value)
  select distinct i.sku_id, 0, 0, 0
  from public.stock_document_items i
  where i.document_id = p_document_id
  order by i.sku_id
  on conflict (sku_id) do nothing;

  perform 1
  from public.inventory_balances b
  where b.sku_id in (
    select i.sku_id
    from public.stock_document_items i
    where i.document_id = p_document_id
  )
  order by b.sku_id
  for update;

  for v_rec in
    select
      i.*,
      s.sku_code,
      s.base_unit_id,
      s.allow_fractional,
      p.name as product_name,
      u.name as unit_name,
      u.is_countable
    from public.stock_document_items i
    join public.product_skus s on s.id = i.sku_id
    join public.products p on p.id = s.product_id
    join public.units u on u.id = i.unit_id
    where i.document_id = p_document_id
    order by i.sku_id, i.id
  loop
    if v_rec.is_countable and not v_rec.allow_fractional
       and v_rec.entered_quantity <> pg_catalog.trunc(v_rec.entered_quantity) then
      raise exception 'FRACTIONAL_QUANTITY_NOT_ALLOWED'
        using errcode = '23514',
              hint = pg_catalog.format('Mã %s không cho phép số lượng lẻ cho đơn vị %s.', v_rec.sku_code, v_rec.unit_name);
    end if;

    if v_doc.doc_type in ('receive', 'issue', 'sale') and v_rec.entered_quantity <= 0 then
      raise exception 'POSITIVE_QUANTITY_REQUIRED'
        using errcode = '23514',
              hint = pg_catalog.format('Số lượng cho chứng từ %s phải lớn hơn 0.', v_doc.doc_type);
    end if;

    select c.factor_to_base, c.selling_price, c.wholesale_price, c.cafe_price, c.is_purchase_unit, c.is_sales_unit
      into v_factor, v_selling_price, v_wholesale_price, v_cafe_price, v_is_purchase_unit, v_is_sales_unit
    from public.sku_unit_conversions c
    where c.sku_id = v_rec.sku_id and c.unit_id = v_rec.unit_id and c.is_active = true;

    if v_factor is null then
      if v_rec.unit_id = v_rec.base_unit_id and v_doc.doc_type in ('issue', 'adjust') then
        v_factor := 1;
      else
        raise exception 'MISSING_UNIT_CONVERSION'
          using errcode = 'P0001', hint = pg_catalog.format('Chưa cấu hình quy đổi đơn vị cho mã %s.', v_rec.sku_code);
      end if;
    end if;

    if v_doc.doc_type = 'receive' and not coalesce(v_is_purchase_unit, false) then
      raise exception 'INVALID_PURCHASE_UNIT'
        using errcode = '23514',
              hint = pg_catalog.format('Đơn vị %s chưa được bật cho nhập hàng trên mã %s.', v_rec.unit_name, v_rec.sku_code);
    end if;

    if v_doc.doc_type = 'sale' and not coalesce(v_is_sales_unit, false) then
      raise exception 'INVALID_SALES_UNIT'
        using errcode = '23514',
              hint = pg_catalog.format('Đơn vị %s chưa được bật cho bán hàng trên mã %s.', v_rec.unit_name, v_rec.sku_code);
    end if;

    v_delta := case v_doc.doc_type
      when 'receive' then pg_catalog.round(v_rec.entered_quantity * v_factor, 3)
      when 'issue'   then -pg_catalog.round(v_rec.entered_quantity * v_factor, 3)
      when 'sale'    then -pg_catalog.round(v_rec.entered_quantity * v_factor, 3)
      when 'adjust'  then pg_catalog.round(v_rec.entered_quantity * v_factor, 3)
      else null
    end;

    if v_delta is null or v_delta = 0 then
      raise exception 'INVALID_MOVEMENT_DELTA'
        using errcode = 'P0001', hint = 'Biến động tồn kho không hợp lệ.';
    end if;

    if v_doc.doc_type = 'sale' then
      v_unit_price := case v_customer_group
        when 'wholesale' then coalesce(v_wholesale_price, v_selling_price)
        when 'vip'       then coalesce(v_wholesale_price, v_selling_price)
        when 'cafe'      then coalesce(v_cafe_price, v_selling_price)
        else v_selling_price
      end;
      if v_unit_price is null then
        raise exception 'MISSING_SELLING_PRICE'
          using errcode = 'P0001', hint = pg_catalog.format('Chưa cấu hình giá bán cho mã %s (%s).', v_rec.sku_code, v_rec.unit_name);
      end if;
    else
      v_unit_price := coalesce(v_rec.unit_price_snapshot, 0);
    end if;

    v_gross := pg_catalog.round(pg_catalog.abs(v_rec.entered_quantity) * v_unit_price)::bigint;

    v_disc_amt := case v_rec.discount_type
      when 'fixed_vnd' then pg_catalog.round(v_rec.discount_value)::bigint
      when 'percent'   then pg_catalog.round(v_gross * v_rec.discount_value / 100.0)::bigint
      else 0
    end;
    if v_disc_amt > v_gross then
      raise exception 'DISCOUNT_EXCEEDS_LINE'
        using errcode = '23514', hint = 'Chiết khấu dòng không được vượt quá thành tiền.';
    end if;

    v_line_total := v_gross - v_disc_amt;
    v_subtotal := v_subtotal + v_gross;
    v_discount_total := v_discount_total + v_disc_amt;

    select * into v_bal from public.inventory_balances where sku_id = v_rec.sku_id;
    v_new_qty := v_bal.quantity_on_hand + v_delta;
    if v_new_qty < 0 then
      raise exception 'INSUFFICIENT_STOCK'
        using errcode = 'P0001', hint = pg_catalog.format('Không đủ tồn kho cho mã %s.', v_rec.sku_code);
    end if;

    if v_delta > 0 then
      if v_doc.doc_type = 'adjust' and v_bal.quantity_on_hand = 0 and coalesce(v_rec.unit_cost_snapshot, 0) <= 0 then
        raise exception 'ADJUST_COST_REQUIRED'
          using errcode = '23514',
                hint = pg_catalog.format('Phiếu điều chỉnh tăng khi tồn kho bằng 0 cần đơn giá vốn hợp lệ cho mã %s.', v_rec.sku_code);
      end if;

      v_value_delta := case
        when v_doc.doc_type = 'receive' then v_line_total
        when v_doc.doc_type = 'adjust' and v_bal.quantity_on_hand = 0 then pg_catalog.round(v_delta * v_rec.unit_cost_snapshot)::bigint
        else pg_catalog.round(v_delta * v_bal.average_unit_cost)::bigint
      end;
      v_new_value := v_bal.inventory_value + v_value_delta;
      v_new_wac := pg_catalog.round(v_new_value::numeric / v_new_qty, 4);
      v_unit_cost_snap := pg_catalog.round(v_value_delta::numeric / v_delta, 4);
      v_cogs_total := 0;
    else
      if v_new_qty = 0 then
        v_cogs_total := v_bal.inventory_value;
        v_new_value := 0;
        v_new_wac := 0;
      else
        v_cogs_total := least(v_bal.inventory_value, pg_catalog.round(pg_catalog.abs(v_delta) * v_bal.average_unit_cost)::bigint);
        v_new_value := v_bal.inventory_value - v_cogs_total;
        v_new_wac := v_bal.average_unit_cost;
      end if;
      v_value_delta := -v_cogs_total;
      v_unit_cost_snap := v_bal.average_unit_cost;
    end if;

    update public.stock_document_items
    set product_name_snapshot = v_rec.product_name,
        sku_code_snapshot = v_rec.sku_code,
        unit_name_snapshot = v_rec.unit_name,
        conversion_factor_snapshot = v_factor,
        base_quantity = pg_catalog.abs(v_delta),
        unit_price_snapshot = v_unit_price,
        discount_amount = v_disc_amt,
        line_total = v_line_total,
        unit_cost_snapshot = v_unit_cost_snap,
        cogs_total_snapshot = case when v_delta < 0 then v_cogs_total else null end
    where id = v_rec.id;

    update public.inventory_balances
    set quantity_on_hand = v_new_qty,
        average_unit_cost = v_new_wac,
        inventory_value = v_new_value,
        updated_at = pg_catalog.now()
    where sku_id = v_rec.sku_id;

    insert into public.inventory_ledger (
      document_id, document_item_id, sku_id, movement_type,
      entered_unit_id, entered_quantity, conversion_factor_snapshot,
      quantity_delta, unit_cost_snapshot, value_delta,
      balance_after, average_cost_after, created_by
    ) values (
      p_document_id, v_rec.id, v_rec.sku_id, v_doc.doc_type,
      v_rec.unit_id, v_rec.entered_quantity, v_factor,
      v_delta, v_unit_cost_snap, v_value_delta,
      v_new_qty, v_new_wac, v_actor_id
    );
  end loop;

  v_total := v_subtotal - v_discount_total;

  if v_doc.doc_type in ('sale', 'receive') then
    if v_init_amt > v_total then
      raise exception 'PAYMENT_EXCEEDS_BALANCE'
        using errcode = '23514', hint = 'Số tiền thanh toán vượt quá tổng giá trị chứng từ.';
    end if;

    v_pay_status := case
      when v_total = 0 or v_init_amt = v_total then 'paid'
      when v_init_amt > 0 then 'partial'
      else 'unpaid'
    end;

    if v_doc.doc_type = 'sale' and v_pay_status in ('unpaid', 'partial') and v_doc.customer_id is null then
      raise exception 'CREDIT_SALE_CUSTOMER_REQUIRED'
        using errcode = '23514', hint = 'Đơn bán ghi nợ hoặc thanh toán một phần bắt buộc phải chọn khách hàng.';
    end if;
  else
    v_init_amt := 0;
    v_pay_status := 'not_applicable';
  end if;

  update public.stock_documents
  set status = 'posted',
      subtotal_amount = v_subtotal,
      line_discount_total = v_discount_total,
      total_amount = v_total,
      paid_amount = v_init_amt,
      payment_status = v_pay_status,
      idempotency_key = p_idempotency_key,
      posted_by = v_actor_id,
      posted_at = pg_catalog.now()
  where id = p_document_id;

  if v_init_amt > 0 and v_doc.doc_type in ('sale', 'receive') then
    v_counterparty := case
      when v_doc.doc_type = 'receive' then 'supplier'
      when v_doc.customer_id is not null then 'customer'
      else 'walk_in'
    end;

    insert into public.payments (
      document_id, counterparty_type, customer_id, supplier_id,
      direction, payment_kind, amount, payment_method, note,
      idempotency_key, created_by
    ) values (
      p_document_id,
      v_counterparty,
      case when v_counterparty = 'customer' then v_doc.customer_id else null end,
      case when v_counterparty = 'supplier' then v_doc.supplier_id else null end,
      case when v_doc.doc_type = 'sale' then 'in' else 'out' end,
      'payment',
      v_init_amt,
      v_init_method,
      'Thanh toán khi ghi sổ chứng từ',
      p_idempotency_key,
      v_actor_id
    );
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (
    v_actor_id,
    'post_stock_document',
    'stock_documents',
    p_document_id::text,
    jsonb_build_object(
      'doc_number', v_doc.doc_number,
      'doc_type', v_doc.doc_type,
      'customer_group', v_customer_group,
      'total_amount', v_total,
      'paid_amount', v_init_amt,
      'payment_status', v_pay_status
    )
  );

  v_response := jsonb_build_object(
    'document_id', p_document_id,
    'doc_number', v_doc.doc_number,
    'status', 'posted',
    'total_amount', v_total,
    'paid_amount', v_init_amt,
    'payment_status', v_pay_status
  );

  perform public.complete_idempotency_key(p_idempotency_key, v_response);
  return v_response;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4) Partial Customer Return RPC: create_sale_return
-- -----------------------------------------------------------------------------
create or replace function public.create_sale_return(
  p_source_document_id uuid,
  p_items jsonb,
  p_refund_method text,
  p_reason text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_req_hash text;
  v_replay jsonb;
  v_response jsonb;
  v_source public.stock_documents%rowtype;
  v_return_doc_id uuid := gen_random_uuid();
  v_return_doc_no text;
  v_elem jsonb;
  v_src_item public.stock_document_items%rowtype;
  v_return_qty numeric(18, 3);
  v_already_returned numeric(18, 3);
  v_base_qty numeric(18, 3);
  v_line_refund bigint;
  v_total_refund bigint := 0;
  v_bal public.inventory_balances%rowtype;
  v_unit_cost numeric(18, 4);
  v_val_delta bigint;
  v_new_qty numeric(18, 3);
  v_new_val bigint;
  v_new_wac numeric(18, 4);
  v_new_item_id uuid;
  v_counterparty text;
begin
  v_actor_role := public.current_user_role();
  if v_actor_role is null or v_actor_role not in ('ADMIN', 'SALES') then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên hoặc Nhân viên bán hàng được lập phiếu trả hàng.';
  end if;

  if p_refund_method not in ('cash', 'bank_transfer', 'debt_offset') then
    raise exception 'INVALID_REFUND_METHOD'
      using errcode = '23514', hint = 'Phương thức hoàn tiền không hợp lệ.';
  end if;

  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'RETURN_REASON_REQUIRED'
      using errcode = '23514', hint = 'Vui lòng nhập lý do trả hàng.';
  end if;

  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' or pg_catalog.jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_RETURN_ITEMS'
      using errcode = '23514', hint = 'Vui lòng chọn ít nhất một sản phẩm để trả.';
  end if;

  v_req_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        jsonb_build_object(
          'source_document_id', p_source_document_id,
          'items', p_items,
          'refund_method', p_refund_method,
          'reason', trim(p_reason)
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  v_replay := public.claim_idempotency_key(p_idempotency_key, v_actor_id, 'create_sale_return', p_source_document_id, v_req_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  -- Lock Tier 1: source sale document
  select * into v_source from public.stock_documents where id = p_source_document_id for update;
  if not found then
    raise exception 'DOCUMENT_NOT_FOUND'
      using errcode = 'P0002', hint = 'Không tìm thấy hóa đơn gốc.';
  end if;
  if v_source.doc_type <> 'sale' or v_source.status <> 'posted' then
    raise exception 'INVALID_DOCUMENT_STATUS'
      using errcode = 'P0001', hint = 'Chỉ có thể trả hàng từ hóa đơn bán đã ghi sổ.';
  end if;
  if p_refund_method = 'debt_offset' and v_source.customer_id is null then
    raise exception 'DEBT_OFFSET_CUSTOMER_REQUIRED'
      using errcode = '23514', hint = 'Khách vãng lai không thể trừ công nợ, vui lòng chọn hoàn tiền mặt hoặc chuyển khoản.';
  end if;

  -- Lock Tier 3: inventory balances for all SKUs in the source document (deterministic order)
  perform 1
  from public.inventory_balances b
  where b.sku_id in (
    select i.sku_id from public.stock_document_items i where i.document_id = p_source_document_id
  )
  order by b.sku_id
  for update;

  v_return_doc_no := 'TH-' || to_char(pg_catalog.now() at time zone 'Asia/Ho_Chi_Minh', 'YYMMDD-HH24MISS') || '-' || substr(v_return_doc_id::text, 1, 4);

  insert into public.stock_documents (
    id, doc_number, doc_type, status, customer_id, parent_document_id,
    subtotal_amount, line_discount_total, total_amount, paid_amount, payment_status,
    reason, note, idempotency_key, created_by, posted_by, posted_at
  ) values (
    v_return_doc_id, v_return_doc_no, 'sale_return', 'draft', v_source.customer_id, p_source_document_id,
    0, 0, 0, 0, 'not_applicable',
    trim(p_reason), 'Trả hàng một phần từ đơn ' || v_source.doc_number, p_idempotency_key, v_actor_id, v_actor_id, pg_catalog.now()
  );

  for v_elem in select * from pg_catalog.jsonb_array_elements(p_items)
  loop
    select * into v_src_item
    from public.stock_document_items
    where id = (v_elem->>'source_item_id')::uuid
      and document_id = p_source_document_id;

    if not found then
      raise exception 'RETURN_ITEM_NOT_FOUND'
        using errcode = 'P0002', hint = 'Dòng hàng trả không thuộc hóa đơn gốc.';
    end if;

    v_return_qty := (v_elem->>'quantity')::numeric(18, 3);
    if v_return_qty is null or v_return_qty <= 0 then
      raise exception 'POSITIVE_QUANTITY_REQUIRED'
        using errcode = '23514', hint = 'Số lượng trả phải lớn hơn 0.';
    end if;

    -- Prevent returning more than originally sold across all previous sale_return docs
    select coalesce(sum(ri.entered_quantity), 0) into v_already_returned
    from public.stock_document_items ri
    join public.stock_documents rd on rd.id = ri.document_id
    where rd.parent_document_id = p_source_document_id
      and rd.doc_type = 'sale_return'
      and rd.status = 'posted'
      and ri.sku_id = v_src_item.sku_id
      and ri.unit_id = v_src_item.unit_id;

    if v_already_returned + v_return_qty > v_src_item.entered_quantity then
      raise exception 'RETURN_QTY_EXCEEDS_SOLD'
        using errcode = '23514',
              hint = pg_catalog.format('Số lượng trả vượt quá số lượng còn lại có thể trả của %s.', coalesce(v_src_item.sku_code_snapshot, 'SKU'));
    end if;

    v_base_qty := pg_catalog.round(v_return_qty * coalesce(v_src_item.conversion_factor_snapshot, 1), 3);
    v_line_refund := pg_catalog.round((v_src_item.line_total::numeric / v_src_item.entered_quantity) * v_return_qty)::bigint;
    v_total_refund := v_total_refund + v_line_refund;

    select * into v_bal from public.inventory_balances where sku_id = v_src_item.sku_id;
    v_unit_cost := coalesce(v_src_item.unit_cost_snapshot, v_bal.average_unit_cost, 0);
    v_val_delta := pg_catalog.round(v_base_qty * v_unit_cost)::bigint;
    v_new_qty := v_bal.quantity_on_hand + v_base_qty;
    v_new_val := v_bal.inventory_value + v_val_delta;
    v_new_wac := case when v_new_qty > 0 then pg_catalog.round(v_new_val::numeric / v_new_qty, 4) else 0 end;

    v_new_item_id := gen_random_uuid();
    insert into public.stock_document_items (
      id, document_id, sku_id, unit_id, entered_quantity,
      product_name_snapshot, sku_code_snapshot, unit_name_snapshot,
      conversion_factor_snapshot, base_quantity, unit_price_snapshot,
      discount_type, discount_value, discount_amount, line_total,
      unit_cost_snapshot, cogs_total_snapshot, note
    ) values (
      v_new_item_id, v_return_doc_id, v_src_item.sku_id, v_src_item.unit_id, v_return_qty,
      v_src_item.product_name_snapshot, v_src_item.sku_code_snapshot, v_src_item.unit_name_snapshot,
      coalesce(v_src_item.conversion_factor_snapshot, 1), v_base_qty, coalesce(v_src_item.unit_price_snapshot, 0),
      'none', 0, 0, v_line_refund,
      v_unit_cost, v_val_delta, 'Trả từ đơn ' || v_source.doc_number
    );

    update public.inventory_balances
    set quantity_on_hand = v_new_qty,
        average_unit_cost = v_new_wac,
        inventory_value = v_new_val,
        updated_at = pg_catalog.now()
    where sku_id = v_src_item.sku_id;

    insert into public.inventory_ledger (
      document_id, document_item_id, sku_id, movement_type,
      entered_unit_id, entered_quantity, conversion_factor_snapshot,
      quantity_delta, unit_cost_snapshot, value_delta,
      balance_after, average_cost_after, created_by
    ) values (
      v_return_doc_id, v_new_item_id, v_src_item.sku_id, 'sale_return',
      v_src_item.unit_id, v_return_qty, coalesce(v_src_item.conversion_factor_snapshot, 1),
      v_base_qty, v_unit_cost, v_val_delta,
      v_new_qty, v_new_wac, v_actor_id
    );
  end loop;

  update public.stock_documents
  set status = 'posted',
      subtotal_amount = v_total_refund,
      total_amount = v_total_refund,
      paid_amount = case when p_refund_method = 'debt_offset' then 0 else v_total_refund end,
      payment_status = case when p_refund_method = 'debt_offset' then 'unpaid' else 'paid' end
  where id = v_return_doc_id;

  if p_refund_method in ('cash', 'bank_transfer') and v_total_refund > 0 then
    v_counterparty := case when v_source.customer_id is not null then 'customer' else 'walk_in' end;
    insert into public.payments (
      document_id, counterparty_type, customer_id, supplier_id,
      direction, payment_kind, amount, payment_method, note,
      idempotency_key, created_by
    ) values (
      v_return_doc_id, v_counterparty, v_source.customer_id, null,
      'out', 'refund', v_total_refund, p_refund_method,
      'Hoàn tiền trả hàng ' || v_return_doc_no || ' (đơn gốc ' || v_source.doc_number || ')',
      p_idempotency_key, v_actor_id
    );
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (
    v_actor_id, 'create_sale_return', 'stock_documents', v_return_doc_id::text,
    jsonb_build_object(
      'doc_number', v_return_doc_no,
      'source_document_id', p_source_document_id,
      'source_doc_number', v_source.doc_number,
      'total_refund', v_total_refund,
      'refund_method', p_refund_method,
      'reason', trim(p_reason)
    )
  );

  v_response := jsonb_build_object(
    'document_id', v_return_doc_id,
    'doc_number', v_return_doc_no,
    'total_amount', v_total_refund,
    'refund_method', p_refund_method
  );
  perform public.complete_idempotency_key(p_idempotency_key, v_response);
  return v_response;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5) Supplier Return RPC: create_supplier_return
-- -----------------------------------------------------------------------------
create or replace function public.create_supplier_return(
  p_supplier_id uuid,
  p_items jsonb,
  p_refund_method text,
  p_reason text,
  p_idempotency_key uuid,
  p_source_document_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_req_hash text;
  v_replay jsonb;
  v_response jsonb;
  v_return_doc_id uuid := gen_random_uuid();
  v_return_doc_no text;
  v_elem jsonb;
  v_sku_id uuid;
  v_unit_id uuid;
  v_qty numeric(18, 3);
  v_unit_price bigint;
  v_factor numeric(18, 6);
  v_base_qty numeric(18, 3);
  v_line_total bigint;
  v_total_amount bigint := 0;
  v_sku_code text;
  v_product_name text;
  v_unit_name text;
  v_base_unit_id uuid;
  v_bal public.inventory_balances%rowtype;
  v_new_qty numeric(18, 3);
  v_val_deduct bigint;
  v_new_val bigint;
  v_new_wac numeric(18, 4);
  v_new_item_id uuid;
begin
  v_actor_role := public.current_user_role();
  if v_actor_role is null or v_actor_role not in ('ADMIN', 'WAREHOUSE') then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên hoặc Nhân viên kho được lập phiếu trả hàng nhà cung cấp.';
  end if;

  if p_supplier_id is null then
    raise exception 'SUPPLIER_REQUIRED'
      using errcode = '23514', hint = 'Vui lòng chọn nhà cung cấp.';
  end if;

  if p_refund_method not in ('cash', 'bank_transfer', 'debt_offset') then
    raise exception 'INVALID_REFUND_METHOD'
      using errcode = '23514', hint = 'Phương thức hoàn tiền không hợp lệ.';
  end if;

  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'RETURN_REASON_REQUIRED'
      using errcode = '23514', hint = 'Vui lòng nhập lý do trả hàng nhà cung cấp.';
  end if;

  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' or pg_catalog.jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_RETURN_ITEMS'
      using errcode = '23514', hint = 'Vui lòng chọn ít nhất một sản phẩm để trả NCC.';
  end if;

  v_req_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        jsonb_build_object(
          'supplier_id', p_supplier_id,
          'source_document_id', p_source_document_id,
          'items', p_items,
          'refund_method', p_refund_method,
          'reason', trim(p_reason)
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  v_replay := public.claim_idempotency_key(p_idempotency_key, v_actor_id, 'create_supplier_return', p_supplier_id, v_req_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  -- Lock Tier 3: deterministic lock on inventory_balances
  perform 1
  from public.inventory_balances b
  where b.sku_id in (
    select (e->>'sku_id')::uuid from pg_catalog.jsonb_array_elements(p_items) e
  )
  order by b.sku_id
  for update;

  v_return_doc_no := 'TNCC-' || to_char(pg_catalog.now() at time zone 'Asia/Ho_Chi_Minh', 'YYMMDD-HH24MISS') || '-' || substr(v_return_doc_id::text, 1, 4);

  insert into public.stock_documents (
    id, doc_number, doc_type, status, supplier_id, parent_document_id,
    subtotal_amount, line_discount_total, total_amount, paid_amount, payment_status,
    reason, note, idempotency_key, created_by, posted_by, posted_at
  ) values (
    v_return_doc_id, v_return_doc_no, 'supplier_return', 'draft', p_supplier_id, p_source_document_id,
    0, 0, 0, 0, 'not_applicable',
    trim(p_reason), 'Trả hàng về nhà cung cấp', p_idempotency_key, v_actor_id, v_actor_id, pg_catalog.now()
  );

  for v_elem in select * from pg_catalog.jsonb_array_elements(p_items)
  loop
    v_sku_id := (v_elem->>'sku_id')::uuid;
    v_unit_id := (v_elem->>'unit_id')::uuid;
    v_qty := (v_elem->>'quantity')::numeric(18, 3);
    v_unit_price := coalesce((v_elem->>'unit_price')::bigint, 0);

    if v_qty is null or v_qty <= 0 then
      raise exception 'POSITIVE_QUANTITY_REQUIRED'
        using errcode = '23514', hint = 'Số lượng trả NCC phải lớn hơn 0.';
    end if;

    select s.sku_code, s.base_unit_id, p.name, u.name
      into v_sku_code, v_base_unit_id, v_product_name, v_unit_name
    from public.product_skus s
    join public.products p on p.id = s.product_id
    join public.units u on u.id = v_unit_id
    where s.id = v_sku_id;

    select c.factor_to_base into v_factor
    from public.sku_unit_conversions c
    where c.sku_id = v_sku_id and c.unit_id = v_unit_id and c.is_active = true;

    if v_factor is null then
      if v_unit_id = v_base_unit_id then
        v_factor := 1;
      else
        raise exception 'MISSING_UNIT_CONVERSION'
          using errcode = 'P0001', hint = pg_catalog.format('Chưa cấu hình quy đổi cho %s.', coalesce(v_sku_code, 'SKU'));
      end if;
    end if;

    v_base_qty := pg_catalog.round(v_qty * v_factor, 3);
    select * into v_bal from public.inventory_balances where sku_id = v_sku_id;
    if not found or v_bal.quantity_on_hand < v_base_qty then
      raise exception 'INSUFFICIENT_STOCK'
        using errcode = 'P0001', hint = pg_catalog.format('Không đủ tồn kho để trả NCC mã %s.', coalesce(v_sku_code, 'SKU'));
    end if;

    v_new_qty := v_bal.quantity_on_hand - v_base_qty;
    if v_new_qty = 0 then
      v_val_deduct := v_bal.inventory_value;
      v_new_val := 0;
      v_new_wac := 0;
    else
      v_val_deduct := least(v_bal.inventory_value, pg_catalog.round(v_base_qty * v_bal.average_unit_cost)::bigint);
      v_new_val := v_bal.inventory_value - v_val_deduct;
      v_new_wac := v_bal.average_unit_cost;
    end if;

    if v_unit_price <= 0 then
      v_unit_price := pg_catalog.round(v_bal.average_unit_cost * v_factor)::bigint;
    end if;
    v_line_total := pg_catalog.round(v_qty * v_unit_price)::bigint;
    v_total_amount := v_total_amount + v_line_total;

    v_new_item_id := gen_random_uuid();
    insert into public.stock_document_items (
      id, document_id, sku_id, unit_id, entered_quantity,
      product_name_snapshot, sku_code_snapshot, unit_name_snapshot,
      conversion_factor_snapshot, base_quantity, unit_price_snapshot,
      discount_type, discount_value, discount_amount, line_total,
      unit_cost_snapshot, cogs_total_snapshot, note
    ) values (
      v_new_item_id, v_return_doc_id, v_sku_id, v_unit_id, v_qty,
      v_product_name, v_sku_code, v_unit_name,
      v_factor, v_base_qty, v_unit_price,
      'none', 0, 0, v_line_total,
      v_bal.average_unit_cost, v_val_deduct, trim(p_reason)
    );

    update public.inventory_balances
    set quantity_on_hand = v_new_qty,
        average_unit_cost = v_new_wac,
        inventory_value = v_new_val,
        updated_at = pg_catalog.now()
    where sku_id = v_sku_id;

    insert into public.inventory_ledger (
      document_id, document_item_id, sku_id, movement_type,
      entered_unit_id, entered_quantity, conversion_factor_snapshot,
      quantity_delta, unit_cost_snapshot, value_delta,
      balance_after, average_cost_after, created_by
    ) values (
      v_return_doc_id, v_new_item_id, v_sku_id, 'supplier_return',
      v_unit_id, v_qty, v_factor,
      -v_base_qty, v_bal.average_unit_cost, -v_val_deduct,
      v_new_qty, v_new_wac, v_actor_id
    );
  end loop;

  update public.stock_documents
  set status = 'posted',
      subtotal_amount = v_total_amount,
      total_amount = v_total_amount,
      paid_amount = case when p_refund_method = 'debt_offset' then 0 else v_total_amount end,
      payment_status = case when p_refund_method = 'debt_offset' then 'unpaid' else 'paid' end
  where id = v_return_doc_id;

  if p_refund_method in ('cash', 'bank_transfer') and v_total_amount > 0 then
    insert into public.payments (
      document_id, counterparty_type, customer_id, supplier_id,
      direction, payment_kind, amount, payment_method, note,
      idempotency_key, created_by
    ) values (
      v_return_doc_id, 'supplier', null, p_supplier_id,
      'in', 'refund', v_total_amount, p_refund_method,
      'NCC hoàn tiền trả hàng ' || v_return_doc_no,
      p_idempotency_key, v_actor_id
    );
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (
    v_actor_id, 'create_supplier_return', 'stock_documents', v_return_doc_id::text,
    jsonb_build_object(
      'doc_number', v_return_doc_no,
      'supplier_id', p_supplier_id,
      'total_amount', v_total_amount,
      'refund_method', p_refund_method,
      'reason', trim(p_reason)
    )
  );

  v_response := jsonb_build_object(
    'document_id', v_return_doc_id,
    'doc_number', v_return_doc_no,
    'total_amount', v_total_amount,
    'refund_method', p_refund_method
  );
  perform public.complete_idempotency_key(p_idempotency_key, v_response);
  return v_response;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6) Operating Cashbook (cashbook_entries) & Cash Shift Closures (cash_shift_closures)
-- -----------------------------------------------------------------------------
create table if not exists public.cashbook_entries (
  id uuid primary key default gen_random_uuid(),
  voucher_no text not null unique check (length(trim(voucher_no)) > 0),
  entry_type text not null check (entry_type in ('income', 'expense')),
  category text not null check (length(trim(category)) > 0),
  payment_method text not null check (payment_method in ('cash', 'bank_transfer')),
  amount bigint not null check (amount > 0),
  occurred_at timestamptz not null default now(),
  note text,
  idempotency_key uuid not null unique,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists idx_cashbook_entries_occurred_at on public.cashbook_entries (occurred_at desc);
alter table public.cashbook_entries enable row level security;

create policy "sales_admin_read_cashbook_entries" on public.cashbook_entries
  for select to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'SALES'])));

create table if not exists public.cash_shift_closures (
  id uuid primary key default gen_random_uuid(),
  shift_date date not null,
  opening_cash bigint not null default 0 check (opening_cash >= 0),
  system_cash_in bigint not null default 0 check (system_cash_in >= 0),
  system_cash_out bigint not null default 0 check (system_cash_out >= 0),
  expected_cash bigint not null default 0,
  actual_cash bigint not null check (actual_cash >= 0),
  difference_amount bigint not null,
  note text,
  closed_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists idx_cash_shift_closures_date on public.cash_shift_closures (shift_date desc, created_at desc);
alter table public.cash_shift_closures enable row level security;

create policy "sales_admin_read_cash_shift_closures" on public.cash_shift_closures
  for select to authenticated
  using ((select public.current_user_has_role(array['ADMIN', 'SALES'])));

create or replace function public.record_cashbook_entry(
  p_entry_type text,
  p_category text,
  p_payment_method text,
  p_amount bigint,
  p_note text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_req_hash text;
  v_replay jsonb;
  v_id uuid := gen_random_uuid();
  v_voucher text;
  v_response jsonb;
begin
  v_actor_role := public.current_user_role();
  if v_actor_role is null or v_actor_role not in ('ADMIN', 'SALES') then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên hoặc Nhân viên bán hàng được lập phiếu thu/chi sổ quỹ.';
  end if;

  if p_entry_type not in ('income', 'expense') then
    raise exception 'INVALID_ENTRY_TYPE'
      using errcode = '23514', hint = 'Loại phiếu phải là thu (income) hoặc chi (expense).';
  end if;

  if p_payment_method not in ('cash', 'bank_transfer') then
    raise exception 'INVALID_PAYMENT_METHOD'
      using errcode = '23514', hint = 'Phương thức thanh toán phải là tiền mặt hoặc chuyển khoản.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'INVALID_AMOUNT'
      using errcode = '23514', hint = 'Số tiền thu/chi phải lớn hơn 0.';
  end if;

  if length(trim(coalesce(p_category, ''))) = 0 then
    raise exception 'CATEGORY_REQUIRED'
      using errcode = '23514', hint = 'Vui lòng chọn hạng mục thu/chi.';
  end if;

  v_req_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        jsonb_build_object(
          'entry_type', p_entry_type,
          'category', trim(p_category),
          'payment_method', p_payment_method,
          'amount', p_amount,
          'note', coalesce(trim(p_note), '')
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  v_replay := public.claim_idempotency_key(p_idempotency_key, v_actor_id, 'record_cashbook_entry', v_id, v_req_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  v_voucher := (case when p_entry_type = 'income' then 'PT-' else 'PC-' end)
    || to_char(pg_catalog.now() at time zone 'Asia/Ho_Chi_Minh', 'YYMMDD-HH24MISS')
    || '-' || substr(v_id::text, 1, 4);

  insert into public.cashbook_entries (
    id, voucher_no, entry_type, category, payment_method, amount, note, idempotency_key, created_by
  ) values (
    v_id, v_voucher, p_entry_type, trim(p_category), p_payment_method, p_amount, nullif(trim(coalesce(p_note, '')), ''), p_idempotency_key, v_actor_id
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (
    v_actor_id, 'record_cashbook_entry', 'cashbook_entries', v_id::text,
    jsonb_build_object(
      'voucher_no', v_voucher,
      'entry_type', p_entry_type,
      'category', trim(p_category),
      'payment_method', p_payment_method,
      'amount', p_amount
    )
  );

  v_response := jsonb_build_object(
    'id', v_id,
    'voucher_no', v_voucher,
    'entry_type', p_entry_type,
    'amount', p_amount
  );
  perform public.complete_idempotency_key(p_idempotency_key, v_response);
  return v_response;
end;
$$;

create or replace function public.close_cash_shift(
  p_shift_date date,
  p_opening_cash bigint,
  p_actual_cash bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_start timestamptz;
  v_end timestamptz;
  v_pay_in bigint := 0;
  v_pay_out bigint := 0;
  v_cb_in bigint := 0;
  v_cb_out bigint := 0;
  v_sys_in bigint;
  v_sys_out bigint;
  v_expected bigint;
  v_diff bigint;
  v_id uuid := gen_random_uuid();
begin
  v_actor_role := public.current_user_role();
  if v_actor_role is null or v_actor_role not in ('ADMIN', 'SALES') then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên hoặc Nhân viên bán hàng được chốt két cuối ngày.';
  end if;

  if p_opening_cash < 0 or p_actual_cash < 0 then
    raise exception 'INVALID_AMOUNT'
      using errcode = '23514', hint = 'Số tiền đầu ca và thực tế trong két không được âm.';
  end if;

  v_start := (p_shift_date::timestamp at time zone 'Asia/Ho_Chi_Minh');
  v_end := ((p_shift_date + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh');

  select
    coalesce(sum(case when direction = 'in' then amount else 0 end), 0),
    coalesce(sum(case when direction = 'out' then amount else 0 end), 0)
  into v_pay_in, v_pay_out
  from public.payments
  where payment_method = 'cash'
    and paid_at >= v_start
    and paid_at < v_end;

  select
    coalesce(sum(case when entry_type = 'income' then amount else 0 end), 0),
    coalesce(sum(case when entry_type = 'expense' then amount else 0 end), 0)
  into v_cb_in, v_cb_out
  from public.cashbook_entries
  where payment_method = 'cash'
    and occurred_at >= v_start
    and occurred_at < v_end;

  v_sys_in := v_pay_in + v_cb_in;
  v_sys_out := v_pay_out + v_cb_out;
  v_expected := p_opening_cash + v_sys_in - v_sys_out;
  v_diff := p_actual_cash - v_expected;

  insert into public.cash_shift_closures (
    id, shift_date, opening_cash, system_cash_in, system_cash_out,
    expected_cash, actual_cash, difference_amount, note, closed_by
  ) values (
    v_id, p_shift_date, p_opening_cash, v_sys_in, v_sys_out,
    v_expected, p_actual_cash, v_diff, nullif(trim(coalesce(p_note, '')), ''), v_actor_id
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (
    v_actor_id, 'close_cash_shift', 'cash_shift_closures', v_id::text,
    jsonb_build_object(
      'shift_date', p_shift_date,
      'opening_cash', p_opening_cash,
      'expected_cash', v_expected,
      'actual_cash', p_actual_cash,
      'difference_amount', v_diff
    )
  );

  return jsonb_build_object(
    'id', v_id,
    'shift_date', p_shift_date,
    'system_cash_in', v_sys_in,
    'system_cash_out', v_sys_out,
    'expected_cash', v_expected,
    'actual_cash', p_actual_cash,
    'difference_amount', v_diff
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 7) Least-privilege grants (authenticated + service_role; zero anon)
-- -----------------------------------------------------------------------------
revoke all on public.cashbook_entries from public, anon, authenticated;
revoke all on public.cash_shift_closures from public, anon, authenticated;
grant select on public.cashbook_entries to authenticated;
grant select on public.cash_shift_closures to authenticated;
grant all on public.cashbook_entries to service_role;
grant all on public.cash_shift_closures to service_role;

revoke all on function public.create_sale_return(uuid, jsonb, text, text, uuid) from public, anon;
grant execute on function public.create_sale_return(uuid, jsonb, text, text, uuid) to authenticated, service_role;

revoke all on function public.create_supplier_return(uuid, jsonb, text, text, uuid, uuid) from public, anon;
grant execute on function public.create_supplier_return(uuid, jsonb, text, text, uuid, uuid) to authenticated, service_role;

revoke all on function public.record_cashbook_entry(text, text, text, bigint, text, uuid) from public, anon;
grant execute on function public.record_cashbook_entry(text, text, text, bigint, text, uuid) to authenticated, service_role;

revoke all on function public.close_cash_shift(date, bigint, bigint, text) from public, anon;
grant execute on function public.close_cash_shift(date, bigint, bigint, text) to authenticated, service_role;
