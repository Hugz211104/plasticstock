---
name: auth-rbac-security
description: >-
  Secures PlastiStock authentication, equal-permission active-account access control,
  PostgreSQL Row Level Security (RLS), SECURITY DEFINER RPCs, mandatory audit logging,
  secret management, and security testing. Activate when working on login/session logic,
  account activation, RLS policies, RPC permissions, audit logs, environment secrets, or
  security audits.
---

# Auth, Access Control & Security

Use this skill for authentication, authorization, database security policies, audit logging, and secret hygiene in PlastiStock. Defer inventory math/state machines to `inventory-management` and general SQL/CLI syntax to `supabase-postgres`.

## Mandatory Requirements

### 1. Supabase Authentication
- **Never** trust `supabase.auth.getSession()` for security decisions—it reads client-controlled storage without revalidating token integrity.
- Use `supabase.auth.getUser()` for server-validated identity checks (catches banned/deleted/revoked accounts immediately).
- Use `supabase.auth.getClaims()` only when fast local asymmetric JWT verification is sufficient and delayed revocation is acceptable.
- Restrict signup to invite-only / admin-provisioned accounts (PlastiStock has **2** authorized store accounts).
- Store `is_active` status in protected `public.user_profiles` and verify `is_active = true` inside DB authorization helpers so a deactivated account loses access immediately.

### 2. Equal Business Permissions (No Role Hierarchy)
- The legacy `OWNER` / `MANAGER` / `STAFF` hierarchy is **removed** from PlastiStock's business authorization model.
- Both active authenticated accounts share **equal business permissions** (products, categories, units/prices, customers, suppliers, receiving, issuing, sales, adjustments, receivables/payables, reports, and eligible reversals).
- **Equal business permissions do NOT mean unrestricted database access**:
  - `anon` (unauthenticated) users have **zero** access to any table or RPC.
  - Deactivated users (`is_active = false`) have **zero** access.
  - Neither user may directly `INSERT`/`UPDATE`/`DELETE` `inventory_balances`, `inventory_ledger`, or `audit_logs`.

### 3. PostgreSQL Row Level Security (RLS)
- Enable RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) on **every** table in `public` in the same migration that creates it (default deny).
- Define explicit policies per command (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) scoped `TO authenticated`.
- Wrap helper calls in scalar subqueries (`(select public.current_user_is_active())`, `(select auth.uid())`) so PostgreSQL caches them as `initPlan`.
- Include `WITH CHECK (...)` on all `INSERT` and `UPDATE` policies.
- Zero direct client write policies on `inventory_balances`, `inventory_ledger`, or `audit_logs`.

### 4. Secure RPC Functions
- Declare elevated RPCs with **`SECURITY DEFINER`** and **`SET search_path = ''`**.
- Fully qualify object names inside `SECURITY DEFINER` functions (`public.table_name`, `pg_catalog.now()`, `auth.uid()`).
- Always call `if not public.current_user_is_active() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;` at the top of every RPC.
- Lock down execution privileges explicitly:
  ```sql
  revoke all on function public.my_rpc(uuid) from public, anon;
  grant execute on function public.my_rpc(uuid) to authenticated;
  ```

### 5. Mandatory Audit Logging
- Because both accounts share equal business permissions, **accountability via `audit_logs` is mandatory**.
- Every material business write (product/price/conversion edits, customer/supplier edits, document post/cancel/reverse, payment recording) must log:
  - `actor_id` (actual `auth.uid()`)
  - `action`
  - `entity_type`
  - `entity_id`
  - `created_at` (`timestamptz`)
  - `before_data` and `after_data` (`jsonb`)
- `audit_logs` is strictly append-only (no `UPDATE`/`DELETE` grants or policies).

### 6. Secret Management
- Only `VITE_SUPABASE_URL` and the public anon/publishable key belong in client code (`VITE_*`).
- **Never** expose `service_role`, DB connection strings, JWT secrets, or Cloudflare API tokens in frontend code, Git history, screenshots, or logs.
- Keep `.env` / `.env.local` in `.gitignore`; commit only `.env.example`.

### 7. Security Testing
- Run Supabase **Security Advisor** after schema/policy changes.
- Write negative integration tests verifying `anon` is denied everything, deactivated accounts are denied immediately, direct writes to `inventory_balances`/`inventory_ledger`/`audit_logs` fail, and both active accounts have equivalent business permissions (see `testing-qa`).

## References

- [references/rbac-matrix-and-rls.md](./references/rbac-matrix-and-rls.md) — Equal-permission access matrix, `current_user_is_active()` helper, RLS policy templates, audit log trigger template, and security test cases.

## Verification Checklist

- [ ] No obsolete `OWNER`/`MANAGER`/`STAFF` hierarchy assumptions remain in policies or RPCs.
- [ ] Every `public` table has RLS enabled and zero `anon` access.
- [ ] All policies use `(select public.current_user_is_active())` and explicit `WITH CHECK` on writes.
- [ ] Every `SECURITY DEFINER` function sets `search_path = ''`, verifies active caller, and revokes `EXECUTE` from `public, anon`.
- [ ] `inventory_balances`, `inventory_ledger`, and `audit_logs` reject direct client writes.
- [ ] `audit_logs` captures `actor_id`, `action`, `entity_type`, `entity_id`, timestamp, and `before_data`/`after_data`.
- [ ] Zero `service_role` or secret keys appear in client code, `VITE_*`, or Git history.
