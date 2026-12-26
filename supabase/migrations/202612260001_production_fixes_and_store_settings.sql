-- =============================================================================
-- PlastiStock Production Migration 0007 (202612260001)
-- 1. Fix P0 PostgreSQL 17 error 0A000 ("FOR UPDATE is not allowed with DISTINCT")
--    in post_stock_document and reverse_stock_document.
-- 2. Split stock_document_items draft policy to eliminate multiple_permissive_policies
--    advisor warning on SELECT.
-- 3. Add public.store_settings singleton table for customizable 80mm receipts.
-- =============================================================================

-- 1) Fix FOR UPDATE lock in post_stock_document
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
  v_factor numeric(18, 6);
  v_selling_price bigint;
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

  if v_doc.status <> 'draft' or v_doc.doc_type = 'reversal' then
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

    select c.factor_to_base, c.selling_price, c.is_purchase_unit, c.is_sales_unit
      into v_factor, v_selling_price, v_is_purchase_unit, v_is_sales_unit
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
      v_unit_price := v_selling_price;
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
      raise exception 'INVALID_INITIAL_PAYMENT'
        using errcode = '23514', hint = 'Số tiền thanh toán ban đầu vượt quá tổng giá trị chứng từ.';
    end if;

    v_pay_status := case
      when v_total = 0 or v_init_amt = v_total then 'paid'
      when v_init_amt > 0 then 'partial'
      else 'unpaid'
    end;

    if v_doc.doc_type = 'sale' and v_pay_status in ('unpaid', 'partial') and v_doc.customer_id is null then
      raise exception 'CREDIT_CUSTOMER_REQUIRED'
        using errcode = '23514', hint = 'Đơn bán chịu hoặc thanh toán một phần bắt buộc chọn khách hàng.';
    end if;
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
      posted_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where id = p_document_id;

  if v_init_amt > 0 then
    v_counterparty := case
      when v_doc.doc_type = 'sale' and v_doc.customer_id is not null then 'customer'
      when v_doc.doc_type = 'receive' and v_doc.supplier_id is not null then 'supplier'
      else 'walk_in'
    end;

    insert into public.payments (
      document_id, counterparty_type, customer_id, supplier_id,
      direction, payment_kind, amount, payment_method,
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
      p_idempotency_key,
      v_actor_id
    );
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    v_actor_id, 'stock_document.post', 'stock_documents', p_document_id::text,
    jsonb_build_object('status', v_doc.status),
    jsonb_build_object('status', 'posted', 'total_amount', v_total, 'paid_amount', v_init_amt, 'payment_status', v_pay_status)
  );

  v_response := jsonb_build_object(
    'document_id', p_document_id,
    'status', 'posted',
    'total_amount', v_total,
    'paid_amount', v_init_amt,
    'payment_status', v_pay_status,
    'replayed', false
  );

  perform public.complete_idempotency_key(p_idempotency_key, v_response);
  return v_response;
end;
$$;

-- 2) Fix FOR UPDATE lock in reverse_stock_document
create or replace function public.reverse_stock_document(
  p_document_id uuid,
  p_idempotency_key uuid,
  p_reason text,
  p_refund_payments boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_req_hash text;
  v_replay jsonb;
  v_response jsonb;
  v_doc public.stock_documents%rowtype;
  v_bal public.inventory_balances%rowtype;
  v_led record;
  v_pay record;
  v_rev_doc_id uuid;
  v_rev_doc_number text;
  v_new_qty numeric(18, 3);
  v_rev_value_delta bigint;
  v_new_value bigint;
  v_new_wac numeric(18, 4);
  v_refund_count integer := 0;
  v_refund_amount bigint := 0;
begin
  if not public.current_user_has_role(array['ADMIN']) then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên mới được đảo chứng từ đã ghi sổ.';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED'
      using errcode = '23514', hint = 'Bắt buộc nhập lý do đảo chứng từ.';
  end if;

  v_req_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        jsonb_build_object(
          'document_id', p_document_id,
          'reason', trim(p_reason),
          'refund_payments', coalesce(p_refund_payments, true)
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  v_replay := public.claim_idempotency_key(p_idempotency_key, v_actor_id, 'reverse_stock_document', p_document_id, v_req_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  -- Lock Tier 1: stock_documents
  select * into v_doc from public.stock_documents where id = p_document_id for update;
  if not found then
    raise exception 'DOCUMENT_NOT_FOUND'
      using errcode = 'P0002', hint = 'Không tìm thấy chứng từ yêu cầu.';
  end if;
  if v_doc.status <> 'posted' or v_doc.doc_type = 'reversal' then
    raise exception 'INVALID_DOCUMENT_STATUS'
      using errcode = 'P0001', hint = 'Chỉ chứng từ đã ghi sổ mới có thể đảo.';
  end if;
  if exists (select 1 from public.stock_documents where reversed_document_id = p_document_id) then
    raise exception 'DOCUMENT_ALREADY_REVERSED'
      using errcode = '23505', hint = 'Chứng từ này đã được đảo trước đó.';
  end if;

  -- Lock Tier 2: all linked payments deterministically (ORDER BY id)
  perform 1
  from public.payments p
  where p.document_id = p_document_id
    and p.payment_kind = 'payment'
  order by p.id
  for update;

  if not p_refund_payments and exists (
    select 1 from public.payments p
    where p.document_id = p_document_id
      and p.payment_kind = 'payment'
      and not exists (select 1 from public.payments r where r.reverses_payment_id = p.id)
  ) then
    raise exception 'LINKED_PAYMENTS_EXIST'
      using errcode = 'P0001', hint = 'Chứng từ còn khoản thanh toán chưa hoàn/đảo.';
  end if;

  -- Lock Tier 3: inventory_balances deterministically (ORDER BY sku_id)
  perform 1
  from public.inventory_balances b
  where b.sku_id in (
    select il.sku_id
    from public.inventory_ledger il
    where il.document_id = p_document_id
  )
  order by b.sku_id
  for update;

  v_rev_doc_number := 'REV-' || v_doc.doc_number || '-' || pg_catalog.nextval('public.reversal_doc_seq')::text;

  insert into public.stock_documents (
    doc_number, doc_type, status, supplier_id, customer_id,
    subtotal_amount, line_discount_total, total_amount, paid_amount, payment_status,
    reason, idempotency_key, reversed_document_id, created_by, posted_by, posted_at
  ) values (
    v_rev_doc_number, 'reversal', 'posted', v_doc.supplier_id, v_doc.customer_id,
    v_doc.subtotal_amount, v_doc.line_discount_total, v_doc.total_amount, 0, 'not_applicable',
    trim(p_reason), p_idempotency_key, p_document_id, v_actor_id, v_actor_id, pg_catalog.now()
  ) returning id into v_rev_doc_id;

  -- Lock Tier 4: compensating inventory_ledger inserts
  for v_led in
    select * from public.inventory_ledger
    where document_id = p_document_id
    order by sku_id, id
  loop
    select * into v_bal from public.inventory_balances where sku_id = v_led.sku_id;
    v_new_qty := v_bal.quantity_on_hand - v_led.quantity_delta;
    if v_new_qty < 0 then
      raise exception 'INSUFFICIENT_STOCK'
        using errcode = 'P0001', hint = 'Không thể đảo phiếu vì hàng đã xuất bán không còn đủ tồn kho.';
    end if;

    v_rev_value_delta := -v_led.value_delta;
    if v_bal.inventory_value + v_rev_value_delta < 0 then
      raise exception 'REVERSAL_VALUE_UNDERFLOW'
        using errcode = 'P0001',
              hint = 'Không thể đảo chứng từ vì giá trị tồn kho còn lại nhỏ hơn giá trị cần đảo.';
    end if;

    if v_new_qty = 0 and v_bal.inventory_value + v_rev_value_delta > 0 then
      v_rev_value_delta := -v_bal.inventory_value;
    end if;

    v_new_value := v_bal.inventory_value + v_rev_value_delta;
    v_new_wac := case when v_new_qty = 0 then 0 else pg_catalog.round(v_new_value::numeric / v_new_qty, 4) end;

    update public.inventory_balances
    set quantity_on_hand = v_new_qty,
        average_unit_cost = v_new_wac,
        inventory_value = v_new_value,
        updated_at = pg_catalog.now()
    where sku_id = v_led.sku_id;

    insert into public.inventory_ledger (
      document_id, document_item_id, sku_id, movement_type,
      entered_unit_id, entered_quantity, conversion_factor_snapshot,
      quantity_delta, unit_cost_snapshot, value_delta,
      balance_after, average_cost_after, reverses_ledger_id, created_by
    ) values (
      v_rev_doc_id, v_led.document_item_id, v_led.sku_id, 'reversal',
      v_led.entered_unit_id, -v_led.entered_quantity, v_led.conversion_factor_snapshot,
      -v_led.quantity_delta, v_led.unit_cost_snapshot, v_rev_value_delta,
      v_new_qty, v_new_wac, v_led.id, v_actor_id
    );
  end loop;

  if p_refund_payments then
    for v_pay in
      select p.* from public.payments p
      where p.document_id = p_document_id
        and p.payment_kind = 'payment'
        and not exists (select 1 from public.payments r where r.reverses_payment_id = p.id)
      order by p.id
    loop
      insert into public.payments (
        document_id, counterparty_type, customer_id, supplier_id,
        direction, payment_kind, amount, payment_method, note,
        idempotency_key, reverses_payment_id, created_by
      ) values (
        p_document_id, v_pay.counterparty_type, v_pay.customer_id, v_pay.supplier_id,
        case when v_pay.direction = 'in' then 'out' else 'in' end,
        'refund', v_pay.amount, v_pay.payment_method, trim(p_reason),
        pg_catalog.gen_random_uuid(), v_pay.id, v_actor_id
      );
      v_refund_count := v_refund_count + 1;
      v_refund_amount := v_refund_amount + v_pay.amount;
    end loop;
  end if;

  perform pg_catalog.set_config('app.allow_doc_reversal', 'on', true);
  update public.stock_documents
  set status = 'reversed',
      paid_amount = 0,
      payment_status = 'not_applicable',
      updated_at = pg_catalog.now()
  where id = p_document_id;
  perform pg_catalog.set_config('app.allow_doc_reversal', 'off', true);

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    v_actor_id, 'stock_document.reverse', 'stock_documents', p_document_id::text,
    jsonb_build_object('status', 'posted', 'paid_amount', v_doc.paid_amount, 'payment_status', v_doc.payment_status),
    jsonb_build_object('status', 'reversed', 'reversal_document_id', v_rev_doc_id, 'reversal_doc_number', v_rev_doc_number, 'refunded_count', v_refund_count, 'refunded_amount', v_refund_amount, 'reason', trim(p_reason))
  );

  v_response := jsonb_build_object(
    'original_document_id', p_document_id,
    'reversal_document_id', v_rev_doc_id,
    'reversal_doc_number', v_rev_doc_number,
    'refunded_payment_count', v_refund_count,
    'refunded_amount', v_refund_amount,
    'status', 'reversed',
    'replayed', false
  );

  perform public.complete_idempotency_key(p_idempotency_key, v_response);
  return v_response;
end;
$$;

-- 3) Fix multiple_permissive_policies on stock_document_items (split FOR ALL into INSERT/UPDATE/DELETE)
drop policy if exists "role_manage_draft_stock_document_items" on public.stock_document_items;

create policy "role_insert_draft_stock_document_items" on public.stock_document_items
  for insert to authenticated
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

create policy "role_update_draft_stock_document_items" on public.stock_document_items
  for update to authenticated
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

create policy "role_delete_draft_stock_document_items" on public.stock_document_items
  for delete to authenticated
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
  );

-- 4) Singleton store settings table for customizable 80mm thermal receipts
create table if not exists public.store_settings (
  id integer primary key default 1 check (id = 1),
  store_name text not null check (length(trim(store_name)) > 0),
  phone text,
  address text,
  receipt_footer text not null default 'Cảm ơn quý khách — Hẹn gặp lại!',
  updated_at timestamptz not null default now()
);

insert into public.store_settings (id, store_name, phone, address, receipt_footer)
values (1, 'PlastiStock', null, null, 'Cảm ơn quý khách — Hẹn gặp lại!')
on conflict (id) do nothing;

create trigger trg_store_settings_updated_at
  before update on public.store_settings
  for each row execute function public.set_updated_at();

create trigger trg_audit_store_settings
  after insert or update on public.store_settings
  for each row execute function public.log_row_audit();

alter table public.store_settings enable row level security;

create policy "active_read_store_settings" on public.store_settings
  for select to authenticated
  using ((select public.current_user_is_active()));

create policy "admin_update_store_settings" on public.store_settings
  for update to authenticated
  using ((select public.current_user_has_role(array['ADMIN'])))
  with check ((select public.current_user_has_role(array['ADMIN'])));

revoke all on public.store_settings from public, anon;
grant select, update on public.store_settings to authenticated;
