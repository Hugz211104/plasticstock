# Supabase Local Directory

- `migrations/`: Ordered SQL migrations (kept empty until Phase 2 when Supabase CLI and Docker are available to verify with `supabase db reset`).
- `functions/`: Optional Supabase Edge Functions if needed later.
- `tests/`: Real PostgreSQL / RLS / concurrency integration tests.

See [../docs/database/schema-proposal.md](../docs/database/schema-proposal.md) for the full schema proposal, ERD, finalized MVP role-permission matrix, RPC contracts, and migration plan.
