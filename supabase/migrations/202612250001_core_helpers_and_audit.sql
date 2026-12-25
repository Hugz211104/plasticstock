-- =============================================================================
-- PlastiStock Production Migration 0001
-- Core helpers, 3-role user profiles (ADMIN / SALES / WAREHOUSE), audit logs,
-- and concurrent-safe idempotency ledger.
-- =============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

-- 3-role user profiles: ADMIN, SALES, WAREHOUSE
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null check (length(trim(full_name)) > 0),
  role text not null default 'SALES' check (role in ('ADMIN', 'SALES', 'WAREHOUSE')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_user_profiles_role_active on public.user_profiles (role, is_active);

create trigger trg_user_profiles_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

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

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.user_profiles p
  where p.id = auth.uid()
    and p.is_active = true
  limit 1;
$$;

create or replace function public.current_user_has_role(p_roles text[])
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
      and p.role = any(p_roles)
  );
$$;

revoke all on function public.current_user_is_active() from public, anon;
grant execute on function public.current_user_is_active() to authenticated;

revoke all on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated;

revoke all on function public.current_user_has_role(text[]) from public, anon;
grant execute on function public.current_user_has_role(text[]) to authenticated;

-- Append-only audit log
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete restrict,
  action text not null check (length(trim(action)) > 0),
  entity_type text not null check (length(trim(entity_type)) > 0),
  entity_id text not null check (length(trim(entity_id)) > 0),
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index idx_audit_logs_entity_created on public.audit_logs (entity_type, entity_id, created_at desc);
create index idx_audit_logs_actor_created on public.audit_logs (actor_id, created_at desc);
create index idx_audit_logs_created_desc on public.audit_logs (created_at desc);

alter table public.audit_logs enable row level security;

-- Generic row-level audit trigger for master data tables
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
    case when tg_op in ('UPDATE', 'DELETE') then pg_catalog.to_jsonb(old) else null end,
    case when tg_op in ('INSERT', 'UPDATE') then pg_catalog.to_jsonb(new) else null end
  );
  return coalesce(new, old);
end;
$$;

create trigger trg_audit_user_profiles
  after insert or update on public.user_profiles
  for each row execute function public.log_row_audit();

-- Prevent privilege escalation and self-lockout on user_profiles
create or replace function public.guard_user_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
begin
  if auth.uid() is null then
    return new;
  end if;

  v_actor_role := public.current_user_role();

  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active) then
    if v_actor_role is distinct from 'ADMIN' then
      raise exception 'UNAUTHORIZED'
        using errcode = '42501',
              hint = 'Chỉ Quản trị viên mới được thay đổi vai trò hoặc trạng thái tài khoản.';
    end if;

    if old.id = auth.uid() then
      raise exception 'ACCOUNT_ACTIVATION_RESTRICTED'
        using errcode = '42501',
              hint = 'Không thể tự hạ quyền hoặc tự vô hiệu hóa tài khoản đang đăng nhập.';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_guard_user_profile_update
  before update on public.user_profiles
  for each row execute function public.guard_user_profile_update();

-- Auto-create profile when an auth user is provisioned via Supabase Dashboard / Admin API
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text;
  v_role text;
begin
  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Nhân viên'
  );
  v_role := case
    when new.raw_user_meta_data->>'role' in ('ADMIN', 'SALES', 'WAREHOUSE')
      then new.raw_user_meta_data->>'role'
    else 'SALES'
  end;

  insert into public.user_profiles (id, full_name, role, is_active)
  values (new.id, v_full_name, v_role, true)
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

revoke all on function public.log_row_audit() from public, anon, authenticated;
revoke all on function public.guard_user_profile_update() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

-- Dedicated idempotency ledger (internal RPC access only; zero client policies)
create table public.idempotency_keys (
  key uuid primary key,
  actor_id uuid not null references auth.users (id) on delete restrict,
  operation text not null check (
    operation in ('post_stock_document', 'record_payment', 'reverse_payment', 'reverse_stock_document')
  ),
  target_id uuid not null,
  request_hash text not null check (length(request_hash) = 64),
  response jsonb,
  status text not null default 'processing' check (status in ('processing', 'completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((status = 'processing' and response is null and completed_at is null)
         or (status = 'completed' and response is not null and completed_at is not null))
);

create index idx_idempotency_keys_actor_created on public.idempotency_keys (actor_id, created_at desc);
alter table public.idempotency_keys enable row level security;

-- Monotonic sequence guaranteeing unique reversal document numbers
create sequence public.reversal_doc_seq as bigint start with 1 increment by 1;
revoke all on sequence public.reversal_doc_seq from public, anon, authenticated;

create or replace function public.claim_idempotency_key(
  p_key uuid,
  p_actor_id uuid,
  p_operation text,
  p_target_id uuid,
  p_request_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt integer := 0;
  v_existing public.idempotency_keys%rowtype;
begin
  if p_key is null then
    raise exception 'IDEMPOTENCY_KEY_REQUIRED'
      using errcode = '23514', hint = 'Thiếu khóa idempotency cho giao dịch.';
  end if;

  loop
    v_attempt := v_attempt + 1;

    insert into public.idempotency_keys (key, actor_id, operation, target_id, request_hash, status)
    values (p_key, p_actor_id, p_operation, p_target_id, p_request_hash, 'processing')
    on conflict (key) do nothing;

    if found then
      return null;
    end if;

    select * into v_existing
    from public.idempotency_keys
    where key = p_key;

    if found then
      if v_existing.actor_id is distinct from p_actor_id
         or v_existing.operation is distinct from p_operation
         or v_existing.target_id is distinct from p_target_id
         or v_existing.request_hash is distinct from p_request_hash then
        raise exception 'IDEMPOTENCY_KEY_CONFLICT'
          using errcode = '23505',
                hint = 'Khóa idempotency đã được sử dụng cho yêu cầu khác.';
      end if;

      if v_existing.status = 'completed' then
        return v_existing.response || jsonb_build_object('replayed', true);
      end if;

      raise exception 'IDEMPOTENCY_KEY_IN_PROGRESS'
        using errcode = '40001',
              hint = 'Yêu cầu đang được xử lý, vui lòng thử lại.';
    end if;

    if v_attempt >= 2 then
      raise exception 'IDEMPOTENCY_KEY_CONTENTION'
        using errcode = '40001',
              hint = 'Không thể đăng ký khóa idempotency do xung đột đồng thời, vui lòng thử lại.';
    end if;
  end loop;
end;
$$;

create or replace function public.complete_idempotency_key(
  p_key uuid,
  p_response jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.idempotency_keys
  set status = 'completed',
      response = p_response,
      completed_at = pg_catalog.now()
  where key = p_key
    and status = 'processing';

  if not found then
    raise exception 'IDEMPOTENCY_COMPLETE_FAILED'
      using errcode = 'P0001',
            hint = 'Không thể hoàn tất trạng thái khóa idempotency.';
  end if;
end;
$$;

revoke all on function public.claim_idempotency_key(uuid, uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.complete_idempotency_key(uuid, jsonb) from public, anon, authenticated;
