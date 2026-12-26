-- =============================================================================
-- PlastiStock / Song Nguyên Migration 0009 (202612260003)
-- Grant server-side service_role access to public tables & sequences so
-- Supabase Edge Functions (e.g. admin-create-user) can verify ADMIN profiles,
-- upsert user_profiles, and write audit_logs.
-- =============================================================================

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
