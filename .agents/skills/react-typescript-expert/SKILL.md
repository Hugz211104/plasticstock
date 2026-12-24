---
name: react-typescript-expert
description: >-
  Guides React, TypeScript strict mode, and Vite frontend architecture for PlastiStock.
  Activate when creating or refactoring React components, custom hooks, Vite configuration,
  TanStack Query v5 server state, React Hook Form + Zod forms, loading/error states, or
  frontend performance optimizations.
---

# React & TypeScript Expert

Use this skill for frontend application architecture, state handling, and TypeScript safety in PlastiStock. Follow `.agents/rules/project-standards.md` for global constraints; use `modern-admin-ui` for visual tokens, responsive layout, and Vietnamese copy, and `supabase-postgres` for database queries/RPC contracts.

## Mandatory Requirements

### 1. TypeScript Strict Mode & Domain Types
- Keep `strict: true`, `noUncheckedIndexedAccess: true`, and `noFallthroughCasesInSwitch: true` enabled.
- Use generated Supabase database types (`Database`) as the source of truth for table/RPC signatures instead of hand-written duplicates.
- Prefer discriminated unions for async UI states and document workflows (`'draft' | 'posted' | 'cancelled'`).
- Handle numeric values from PostgreSQL/forms explicitly; validate and parse with Zod at boundaries.

### 2. Feature-Oriented React Architecture
- Organize code by business feature (e.g., `src/features/products`, `src/features/documents`, `src/features/inventory`) rather than giant global folders when the app grows.
- Keep components focused on rendering and local UI state; move data fetching, mutation wiring, and non-trivial derivation into custom hooks (`useProducts`, `usePostDocument`).
- Keep route pages thin: compose feature containers, error boundaries, and layout shells.
- Use single-responsibility composition (children, slots, small focused subcomponents) instead of deeply nested conditional props.

### 3. TanStack Query v5 (Server State)
- **Always** use v5 single-object signatures (`useQuery({ queryKey, queryFn })`, `useMutation({ mutationFn })`, `queryClient.invalidateQueries({ queryKey })`).
- Use `gcTime` (never removed `cacheTime`) and `isPending` / `isLoading` (never removed `isInitialLoading`).
- **Never** use removed `onSuccess`, `onError`, or `onSettled` callbacks on `useQuery`; keep side effects inside `useMutation` callbacks or explicit event handlers.
- Centralize query keys in per-feature key factories so invalidation after stock mutations hits exact dependent views (balances, ledger, document detail, low-stock alerts).
- Set intentional `staleTime`: keep volatile stock balances fresh (short `staleTime` or `0`), while slowly changing lookup tables (units, categories) can use longer `staleTime`.
- Do **not** optimistically mutate stock balances before the database RPC confirms the transaction.

### 4. React Hook Form + Zod Validation
- Pair `useForm` with `zodResolver(schema)` from `@hookform/resolvers/zod`.
- Infer form value types with `z.infer<typeof schema>`; keep Zod schemas close to the feature boundary.
- Use `useFieldArray` for multi-line receiving/issuing document items with stable keys (`field.id`, never array index).
- Guard submit buttons with `isSubmitting` / mutation `isPending` and preserve an idempotency key per draft submission attempt (see `inventory-management`).
- Surface server/RPC errors clearly via `setError` (field-level) or form-level alert without discarding the user's unsaved inputs.

### 5. Error, Loading, and Empty States
- Every async view must handle four states cleanly: **loading** (skeleton matching layout), **error** (actionable retry + safe message), **empty** (contextual CTA or filter reset), and **success**.
- Wrap route sections in a React Error Boundary so unexpected render crashes do not blank the entire app.
- Map Supabase/PostgREST errors through a single helper that logs structured diagnostics in dev and shows safe Vietnamese messages to users (never leak raw SQL/stack traces).

### 6. Vite Configuration & Environment
- Type `import.meta.env` via `src/vite-env.d.ts` (including `ImportMetaEnv` for `VITE_SUPABASE_URL` and the public anon/publishable key).
- Use path alias `@/` consistently in both `vite.config.ts` and `tsconfig.json` if configured by the repo.
- Never import server-only packages or Node built-ins into client code.

## Recommended Practices

- **Performance**: Measure before adding `useMemo`/`useCallback`; prefer derived variables for cheap math and split heavy routes with `React.lazy` + `Suspense`. Use virtualization only when a rendered table/list exceeds a few hundred DOM rows.
- **State minimization**: Keep server data in TanStack Query, form state in React Hook Form, shareable filters/pagination in URL search params, and reserve React Context for low-frequency globals (auth session, theme).
- **Custom hooks hygiene**: Return cohesive objects with explicit types and clean up listeners/timers inside `useEffect`.

## References

- [references/patterns.md](./references/patterns.md) — Strict `tsconfig` flags, TanStack Query v5 key factory & mutation invalidation, RHF + Zod line-item form pattern, ErrorBoundary, and Vite env typing.

## Verification Checklist

- [ ] `npx tsc --noEmit` passes with zero errors and no added `any` / `@ts-ignore`.
- [ ] All TanStack Query calls use v5 object syntax (`gcTime`, `isPending`, no `useQuery` side-effect callbacks).
- [ ] Stock-changing mutations invalidate affected queries without optimistic balance overwrites.
- [ ] Forms use `zodResolver` with inferred types and handle double-click submission safely.
- [ ] Every data view renders explicit loading, error (with retry), empty, and success states.
- [ ] `npm run build` succeeds with clean Vite bundling and zero server-secret imports.
