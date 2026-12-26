-- =============================================================================
-- PlastiStock / Song Nguyên Migration 0010 (202612260004)
-- Add phone and unique 12-digit CCCD columns to public.user_profiles
-- and update admin_update_user_profile RPC.
-- =============================================================================

alter table public.user_profiles
  add column if not exists phone text check (phone is null or phone ~ '^[0-9]{9,11}$'),
  add column if not exists cccd text check (cccd is null or cccd ~ '^[0-9]{12}$');

create unique index if not exists idx_user_profiles_cccd_unique
  on public.user_profiles (cccd)
  where cccd is not null;

create or replace function public.admin_update_user_profile(
  p_user_id uuid,
  p_full_name text,
  p_role text,
  p_is_active boolean,
  p_phone text default null,
  p_cccd text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_target public.user_profiles%rowtype;
  v_phone text := nullif(pg_catalog.regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '');
  v_cccd text := nullif(pg_catalog.regexp_replace(coalesce(p_cccd, ''), '[^0-9]', '', 'g'), '');
begin
  if not public.current_user_has_role(array['ADMIN']) then
    raise exception 'UNAUTHORIZED'
      using errcode = '42501', hint = 'Chỉ Quản trị viên mới được quản lý tài khoản nhân sự.';
  end if;

  if p_role not in ('ADMIN', 'SALES', 'WAREHOUSE') then
    raise exception 'INVALID_ROLE'
      using errcode = '23514', hint = 'Vai trò tài khoản không hợp lệ.';
  end if;

  if length(trim(coalesce(p_full_name, ''))) = 0 then
    raise exception 'INVALID_FULL_NAME'
      using errcode = '23514', hint = 'Họ tên không được để trống.';
  end if;

  if v_phone is not null and v_phone !~ '^[0-9]{9,11}$' then
    raise exception 'INVALID_PHONE'
      using errcode = '23514', hint = 'Số điện thoại phải gồm 9 đến 11 chữ số.';
  end if;

  if v_cccd is not null and v_cccd !~ '^[0-9]{12}$' then
    raise exception 'INVALID_CCCD'
      using errcode = '23514', hint = 'Số CCCD phải gồm đúng 12 chữ số.';
  end if;

  select * into v_target from public.user_profiles where id = p_user_id for update;
  if not found then
    raise exception 'USER_NOT_FOUND'
      using errcode = 'P0002', hint = 'Không tìm thấy tài khoản nhân sự.';
  end if;

  if p_user_id = v_actor_id and (p_role <> v_target.role or p_is_active <> v_target.is_active) then
    raise exception 'ACCOUNT_ACTIVATION_RESTRICTED'
      using errcode = '42501', hint = 'Không thể tự hạ quyền hoặc tự vô hiệu hóa tài khoản đang đăng nhập.';
  end if;

  update public.user_profiles
  set full_name = trim(p_full_name),
      role = p_role,
      is_active = p_is_active,
      phone = v_phone,
      cccd = v_cccd,
      updated_at = pg_catalog.now()
  where id = p_user_id;

  return jsonb_build_object(
    'id', p_user_id,
    'full_name', trim(p_full_name),
    'role', p_role,
    'is_active', p_is_active,
    'phone', v_phone,
    'cccd', v_cccd
  );
end;
$$;

revoke all on function public.admin_update_user_profile(uuid, text, text, boolean, text, text) from public, anon;
grant execute on function public.admin_update_user_profile(uuid, text, text, boolean, text, text) to authenticated;
