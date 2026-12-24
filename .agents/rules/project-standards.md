---
trigger: always_on
description: Persistent engineering, security, domain, and workflow constraints for PlastiStock.
---

# PlastiStock Project Standards

These rules apply to **every** task in this repository. Task-specific procedures live in `.agents/skills/`.

## Mandatory Constraints

1. **TypeScript strict mode**: Enable `strict: true` (plus `noUncheckedIndexedAccess` and `noImplicitOverride` when initializing `tsconfig.json`). Do not bypass type safety with `any`, `@ts-ignore`, or unvalidated type assertions.
2. **Vietnamese default UI language**: All user-facing labels, buttons, empty states, notifications, and validation messages must be in natural Vietnamese. Code identifiers, SQL schema names, commit messages, and technical comments remain in English.
3. **PostgreSQL primary database**: Store all persistent business data in Supabase PostgreSQL. Keep critical invariants, calculations, and constraints in the database layer.
4. **Zod input validation**: Validate all user forms, URL/query parameters, and external or RPC boundary payloads with Zod before sending or consuming them. Infer TypeScript types from schemas.
5. **No exposed `service_role` credentials**: Never place Supabase `service_role` (or secret API) keys in frontend code, `VITE_*` variables, client bundles, tests run in browsers, or version control.
6. **Database-enforced authorization**: Enforce all access control via PostgreSQL Row Level Security (RLS) and authorization checks inside RPC functions. Both active accounts share equal business permissions, while unauthenticated (`anon`) and deactivated users have zero access.
7. **Never overwrite inventory balances from frontend**: Frontend code must never execute direct `INSERT`/`UPDATE`/`DELETE` statements against inventory balance tables. All balance changes flow exclusively through atomic database RPC functions.
8. **Mandatory transaction history & snapshots**: Every stock movement (receiving, issuing, sale, adjustment, reversal) must write an immutable entry to `inventory_ledger` and snapshot product name, SKU, unit name, conversion factor, selling/unit price, quantity, discount, and line total on document lines.
9. **Atomic inventory operations**: Posting, adjusting, paying, or reversing any stock document must execute inside a single PostgreSQL transaction so header status, snapshots, ledger entries, balances, and audit logs succeed or fail together.
10. **Never silently delete completed business transactions**: Posted/completed business documents and ledger rows are immutable. Correct mistakes through explicit cancellation/reversal workflows that record compensating entries and audit metadata (`actor_id`, `action`, `entity_type`, `entity_id`, timestamp, `before_data`/`after_data`).
11. **Independent unit prices & per-product conversions**: Configure conversion factors and selling prices independently per product and packaging unit; never auto-derive selling prices from the base-unit price.
12. **Tests required for critical inventory logic**: Any change touching unit conversion, independent selling prices, snapshots, stock balances, ledger entries, concurrency locking, idempotency, reversals, audit logs, or RLS/authz requires automated tests before completion.
13. **No unnecessary dependencies**: Prefer existing packages, browser/Web APIs, PostgreSQL built-ins, and React/Tailwind primitives. Do not add a new library when a few clear lines solve the problem.
14. **Preserve existing project structure**: Keep established folder layouts, naming conventions, and layer boundaries unless a justified refactor is explicitly planned and approved.

## Skill Routing

Activate the matching skill before executing specialized work:

| Task Area | Skill |
| :--- | :--- |
| React components, hooks, Vite, TS strict, TanStack Query, RHF + Zod | `react-typescript-expert` |
| Schema design, SQL migrations, constraints, indexes, transactions, RPCs | `supabase-postgres` |
| SKUs, UoM/conversions, receipts/issues, ledger, adjustments, concurrency, reversals | `inventory-management` |
| Supabase Auth, equal-permission active accounts, RLS, secure RPCs, audit logs, secrets | `auth-rbac-security` |
| Dashboard layout, Tailwind CSS v4 tokens, responsive UX, Vietnamese UI, a11y | `modern-admin-ui` |
| Vitest, React Testing Library, Playwright, DB concurrency & authz tests | `testing-qa` |
| Cloudflare Pages, Supabase prod config, env vars, backups, restore, rollback | `deployment-backup` |
| Pull request / diff review, architecture, security, DB, inventory & bug audit | `code-review` |
