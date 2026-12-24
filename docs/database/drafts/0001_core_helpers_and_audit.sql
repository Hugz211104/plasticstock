-- =============================================================================
-- DRAFT ONLY — NOT EXECUTED / NOT SYNTAX-VERIFIED AGAINST POSTGRESQL
-- File: docs/database/drafts/0001_core_helpers_and_audit.sql
-- Pending Decisions: D-07 (account deactivation ops via Admin/Dashboard)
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

-- SEM-06: trigger functions must not be directly callable by application roles
revoke all on function public.set_updated_at() from public, anon, authenticated;

-- Equal-permission user profiles (no OWNER/MANAGER/STAFF hierarchy)
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null check (length(trim(full_name)) > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

revoke all on function public.current_user_is_active() from public, anon;
grant execute on function public.current_user_is_active() to authenticated;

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

-- Guard D-07: prevent authenticated client sessions from toggling is_active
create or replace function public.guard_user_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.is_active is distinct from old.is_active then
    raise exception 'ACCOUNT_ACTIVATION_RESTRICTED'
      using errcode = '42501',
            hint = 'Trạng thái kích hoạt tài khoản chỉ được thay đổi qua quản trị Supabase.';
  end if;
  return new;
end;
$$;

create trigger trg_guard_user_profile_update
  before update on public.user_profiles
  for each row execute function public.guard_user_profile_update();

-- Lock down SECURITY DEFINER trigger functions from direct RPC execution
revoke all on function public.log_row_audit() from public, anon, authenticated;
revoke all on function public.guard_user_profile_update() from public, anon, authenticated;

-- SEM-02 / SEM-03: dedicated idempotency ledger (internal RPC access only; zero client policies)
-- Transaction isolation assumption: designed for PostgreSQL default READ COMMITTED.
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

-- SEM-07: monotonic sequence guaranteeing unique reversal document numbers
create sequence public.reversal_doc_seq as bigint start with 1 increment by 1;
revoke all on sequence public.reversal_doc_seq from public, anon, authenticated;

-- Internal RPC helper: atomically claim idempotency key or return replayed response.
-- Returns NULL when the caller won the claim and must execute business logic + complete_idempotency_key().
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

    -- Under READ COMMITTED, SELECT blocks if the winning transaction is still uncommitted.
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

    -- Winner rolled back before commit; retry claim once.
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
