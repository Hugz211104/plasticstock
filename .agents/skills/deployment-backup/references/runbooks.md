# Deployment, Backup & Rollback Runbooks

## 1. Cloudflare Pages Static Files

### `public/_redirects` (Optional if using native SPA fallback)

Only needed if mixing static/custom rules alongside SPA fallback (and no top-level `404.html` exists):

```text
/* /index.html 200
```

### `public/_headers`

```text
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/index.html
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

(Verify `Content-Security-Policy` separately once final Supabase domain and font hosts are locked in.)

## 2. Logical Backup & Restore Drill Commands

> Never commit credentials. Export `PROD_DB_URL` / `TEST_DB_URL` only inside secure CI or ephemeral local shells.

### Backup (`pg_dump` custom format)

```bash
pg_dump "$PROD_DB_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  --schema=public \
  --file="plastistock_$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Encrypt the resulting `.dump` file (e.g., `age` or cloud-side KMS encryption) before uploading to off-site private storage.

### Restore Drill (into empty throwaway database)

```bash
pg_restore \
  --dbname="$TEST_DB_URL" \
  --no-owner \
  --no-acl \
  --clean \
  --if-exists \
  plastistock_YYYYMMDDTHHMMSSZ.dump
```

Post-restore checks:
1. Confirm `public.inventory_balances` and `public.inventory_ledger` row counts.
2. Run the reconciliation query from `inventory-management/references/ledger-and-rpc.md` -> must return **0 rows**.
3. Confirm `pg_tables.rowsecurity = true` on all `public` tables:
   ```sql
   select tablename, rowsecurity
   from pg_tables
   where schemaname = 'public'
   order by tablename;
   ```
4. Drop/wipe the throwaway DB once verified and log actual elapsed restore time.

## 3. Post-Deploy Smoke Test Checklist

- [ ] Landing page & deep-linked route (e.g., `/inventory`) load with HTTP `200` on hard refresh.
- [ ] Zero uncaught console errors or failed network requests (`4xx`/`5xx`) on initial load.
- [ ] Authorized user signs in successfully and sees Vietnamese navigation.
- [ ] Inventory balances and recent ledger rows render with correct `vi-VN` formatting.
- [ ] In **staging** (never polluting prod data): create draft -> post -> verify balance -> reverse -> verify reconciliation = 0.
- [ ] Confirm mobile viewport (`390px`) opens navigation and displays inventory cleanly.
- [ ] Check Supabase Advisors & error logs 15 minutes after release.

## 4. Incident Rollback Playbook

| Scenario | Immediate Action | Follow-Up |
| :--- | :--- | :--- |
| **Broken frontend release** | Roll back to previous Cloudflare Pages deployment in Dashboard (instant). | Fix forward in Git, add regression test, redeploy after staging pass. |
| **Migration failed mid-run** | Confirm transaction rolled back (check `supabase_migrations.schema_migrations`). Keep previous frontend live. | Fix migration locally, reset & re-test, push forward. |
| **Logic bug posted bad stock rows** | Freeze affected actions (maintenance notice / disable RPC temporarily if severe). **Do not** manually `UPDATE` balances. | Issue compensating reversal documents or approved adjustment RPC with audit notes. |
| **Severe data corruption / accidental loss** | Pause app traffic. Escalate to store operator with exact incident timestamp. | Restore PITR or latest encrypted backup to a **new** instance first, reconcile ledger, validate, then cut over. |
