---
name: deployment-backup
description: >-
  Guides Cloudflare Pages deployment, Supabase production configuration, environment variables,
  database migration rollouts, backup strategies, restore verification drills, post-deploy smoke
  tests, and rollback runbooks for PlastiStock. Activate when preparing releases, configuring
  hosting/CI/CD, managing env vars, scheduling backups, testing restores, or executing rollbacks.
---

# Deployment & Backup

Use this skill for shipping, configuring, backing up, verifying, and rolling back PlastiStock in staging and production. Defer schema authoring to `supabase-postgres` and RBAC/secret rules to `auth-rbac-security`.

## Mandatory Requirements

### 1. Cloudflare Pages Deployment (Vite SPA)
- Build command: `npm run build` producing static assets in `dist/`.
- Deploy via Git integration or Wrangler CLI:
  ```bash
  npx wrangler pages deploy dist --project-name <PROJECT_NAME>
  ```
  (Use `wrangler pages deploy`, never deprecated `wrangler pages publish`.)
- **SPA routing**: Cloudflare Pages automatically serves `index.html` with `200` for unmatched routes when no top-level `404.html` exists. If custom redirects are mixed in, add `public/_redirects` containing `/* /index.html 200` (Vite copies `public/` into `dist/`).
- Add security/cache headers in `public/_headers` (long immutable cache for hashed `/assets/*`, `no-cache` for `index.html`, baseline CSP/frame/nosniff headers).
- Separate **Production** (`main` branch) and **Preview** deployments pointing at separate Supabase environments (never let PR previews mutate production stock!).

### 2. Supabase Production Configuration
- Maintain separate Supabase projects for **staging** and **production** (plus local Docker for development).
- Configure **Site URL** and **Redirect URLs** explicitly (exact Cloudflare Pages production domain; avoid overly broad wildcards).
- Restrict signup to invite-only / admin-provisioned accounts so outsiders cannot register into an internal store system.
- Enable **Security Advisor** and **Performance Advisor** checks before production launch; resolve all critical findings.
- Verify connection pooler / SSL enforcement settings when running scheduled backups or scripts.

### 3. Environment Variables
- Configure build-time frontend variables per environment in Cloudflare Pages (**Production** vs **Preview**):
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY` (public anon/publishable key only)
- **Remember**: Vite inlines `VITE_*` variables into static JavaScript bundles at build time. Changing an env var requires a **rebuild/redeploy**.
- Store privileged credentials (`SUPABASE_DB_URL`, `SUPABASE_ACCESS_TOKEN`, `CLOUDFLARE_API_TOKEN`) strictly in CI secret stores or operator password managers—never in Cloudflare Pages client build vars or Git.

### 4. Production Database Migrations
- Always take or confirm a fresh backup/PITR checkpoint **before** applying production migrations that alter data or high-traffic tables.
- Verify migration order locally via `supabase db reset` first, then run `supabase db push` against the linked staging project, run smoke tests, and only then push to production.
- **Deploy order rule**:
  - For additive/expand migrations: **DB first**, then **frontend**.
  - For destructive/contract migrations: **frontend stops using old schema first**, confirm live, then **DB contract migration**.
- Never run unreviewed manual DDL directly in the production SQL Editor.

### 5. Backup Strategies
- Combine two independent backup layers:
  1. **Platform backups**: Enable Supabase automated daily backups (and Point-in-Time Recovery / PITR if plan/business RPO requires sub-daily recovery).
  2. **Off-site logical backups**: Run scheduled encrypted `pg_dump` exports (schema + data, separate from Supabase account) stored in private object storage with versioned retention.
- Define explicit targets (document store values in ops notes):
  - Example baseline: daily off-site retention (30 daily, 12 monthly) + PITR for active retail stores.
  - Record exact **RPO** (acceptable data loss window) and **RTO** (acceptable restore time).

### 6. Restore Verification
- **An untested backup is not a backup.** Schedule periodic restore drills (at least quarterly, and before major migrations) into a **throwaway staging/local database**.
- Verify after every restore drill:
  1. Schema and migrations table intact.
  2. Row counts match expected snapshot for `product_skus`, `stock_documents`, `inventory_ledger`, `inventory_balances`.
  3. **Reconciliation query returns 0 mismatched rows** (see `inventory-management`).
  4. RLS and `current_user_role()` remain enabled and functional.
- Record drill date, duration (actual RTO), and operator notes.

### 7. Deployment Verification (Smoke Tests)
- After every production deploy, execute the concise smoke checklist in [references/runbooks.md](./references/runbooks.md) before announcing completion: app load, auth login, catalog/balance read, deep-link refresh (`200`), zero console errors, reconciliation green.

### 8. Rollback Documentation
- **Frontend rollback**: Instant rollback to the previous Cloudflare Pages deployment via Dashboard (Deployments -> Rollback) or redeploying the previous Git commit.
- **Database rollback**: Prefer **forward-fix migrations** over destructive down-migrations on live inventory data. Reserve PITR/logical restore strictly for severe corruption/data loss, with written incident sign-off from the store owner/operator.

## Recommended Practices

- Automate `tsc --noEmit`, unit tests, and `npm run build` in CI before deploying to production.
- Pin Node and Wrangler versions in CI/project config for reproducible builds.
- Document emergency contacts and store downtime window expectations alongside the ops runbook.

## References

- [references/runbooks.md](./references/runbooks.md) — `public/_headers` & `_redirects` templates, `pg_dump`/restore commands, post-deploy smoke checklist, and incident rollback playbook.

## Verification Checklist

- [ ] Production and Preview builds use separate Supabase projects and never expose `service_role`.
- [ ] `public/_headers` caches hashed assets safely and keeps `index.html` fresh.
- [ ] Supabase Auth redirect URLs are exact and public self-signup is restricted.
- [ ] Migration rollout follows expand -> deploy -> contract order with a pre-migration backup.
- [ ] Off-site backups are encrypted, retained, and restore-tested with 0 reconciliation drift.
- [ ] Post-deploy smoke test and rollback steps are verified and documented.
