# PlastiStock — Local Development & Staging Environment Guide

> **Safety Rule**: Never connect local development or PR preview builds to production. Always use local Docker Supabase for development/tests and a dedicated **staging** Supabase project for remote verification.

---

## 1. Installing Missing Local System Tools (Windows)

System software is **not** installed automatically. Install Docker Desktop manually:

### Docker Desktop (Required for local Supabase & PostgreSQL integration tests)
```powershell
# Option A: via winget (run in an elevated PowerShell if prompted)
winget install --id Docker.DockerDesktop -e

# Option B: download installer directly from https://www.docker.com/products/docker-desktop/
```
After installing:
1. Restart Windows if prompted (enables WSL 2 backend).
2. Launch **Docker Desktop** and wait until the engine status shows **Running**.
3. Verify:
   ```powershell
   docker --version
   docker info --format "{{.ServerVersion}}"
   ```

### Supabase CLI (Already installed as project devDependency)
Run via `npx.cmd supabase` (or `npm.cmd exec supabase --`):
```powershell
npx.cmd supabase --version
```

### Optional: `psql` Client
Not strictly required — you can run SQL directly via `docker exec` or Supabase Studio (`http://127.0.0.1:54323`).

---

## 2. Environment Variables Matrix

| Variable | Local (`.env.local`) | Cloudflare Preview (Staging) | Cloudflare Production |
| :--- | :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | `http://127.0.0.1:54321` | Staging project URL | Production project URL |
| `VITE_SUPABASE_ANON_KEY` | Local publishable/anon key from `supabase status` | Staging anon/publishable key | Production anon/publishable key |

- Copy `.env.example` to `.env.local`. **Never** commit `.env.local`.
- **Never** place `service_role`, `sb_secret_`, DB passwords, or access tokens in `VITE_*` variables or frontend code.
- Changing any `VITE_*` variable on Cloudflare Pages requires a **rebuild/redeploy** (Vite inlines them at build time).

---

## 3. Dedicated Staging Supabase Project Setup

1. Create a separate Supabase project named e.g. `plastistock-staging` (do not reuse production).
2. In **Authentication -> Providers -> Email**:
   - Disable **Allow new users to sign up** (`enable_signup = false`).
   - Provision the 2 authorized store test accounts via **Authentication -> Users -> Add user**.
3. In **Authentication -> URL Configuration**:
   - Set **Site URL** to your Cloudflare Pages staging/preview URL.
   - Add exact **Redirect URLs** (avoid broad wildcards).
4. Link CLI to staging **only when ready to deploy verified migrations**:
   ```powershell
   npx.cmd supabase login
   npx.cmd supabase link --project-ref <STAGING_PROJECT_REF>
   ```

---

## 4. Phase 2 Migration Execution Procedure (After Customer Sign-Off)

1. Confirm customer has approved the **6 PROPOSED** defaults in [docs/business-requirements.md](../business-requirements.md).
2. Start local Supabase stack (requires Docker Desktop running):
   ```powershell
   npx.cmd supabase start
   npx.cmd supabase status
   ```
3. Apply migrations from scratch locally:
   ```powershell
   npx.cmd supabase db reset
   ```
4. Run all 12 PostgreSQL integration tests against local Supabase (see `supabase/tests/integration-plan.test.ts`).
5. Run Supabase Security Advisor & Performance Advisor checks.
6. Regenerate real TypeScript types from the migrated local database:
   ```powershell
   npx.cmd supabase gen types typescript --local > src/types/database.types.ts
   ```
7. Run frontend checks (`npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run test`, `npm.cmd run build`).
8. Push verified migrations to **staging** first:
   ```powershell
   npx.cmd supabase db push
   ```
9. Only after staging smoke tests pass and explicit approval is given, link and push to **production** with a pre-migration backup.
