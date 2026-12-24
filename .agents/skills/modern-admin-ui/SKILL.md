---
name: modern-admin-ui
description: >-
  Guides modern SaaS admin UI design, React + Tailwind CSS v4 styling, responsive desktop/mobile
  layouts, Vietnamese localization, accessibility, data tables, search/filtering, forms, modals,
  and design tokens for PlastiStock. Activate when building dashboards, navigation shells, tables,
  filters, forms, dialogs, status badges, or Vietnamese copy.
---

# Modern Admin UI (PlastiStock)

Use this skill for visual design, responsive ergonomics, Vietnamese localization, and accessibility in PlastiStock's warehouse/store admin interface. Defer React state/Query/RHF/Zod plumbing to `react-typescript-expert`.

## Mandatory Requirements

### 1. Tailwind CSS v4 & Consistent Design Tokens
- Use Tailwind CSS v4 CSS-first configuration (`@import "tailwindcss";` + `@theme` in the main CSS entry) with semantic tokens for surfaces, borders, text, primary brand, and stock/document statuses.
- Do **not** scatter arbitrary hex values across components—reference semantic token utilities (`bg-surface`, `text-ink-muted`, `border-border`, `text-danger`, etc.).
- Keep visual hierarchy calm and operational (high readability for long warehouse shifts, clear primary action per screen, minimal decorative noise).

### 2. Responsive Desktop & Mobile Layouts
- **Desktop (`>= 1024px`)**: Fixed/collapsible left sidebar navigation, sticky top bar (breadcrumbs/search/user role badge), comfortable content max-width with crisp density for multi-column tables.
- **Mobile (`< 768px`)**: Slide-over navigation drawer or compact bottom nav for top workflows (*Tổng quan*, *Tồn kho*, *Nhập/Xuất*, *Sản phẩm*), touch targets `>= 44px × 44px`, and no horizontal page overflow.
- Convert wide data tables to scannable **stacked cards** on small screens (showing SKU code, name, primary stock quantity, status badge, and key action) rather than forcing cramped horizontal scrolling for routine lookups.

### 3. Vietnamese Localization
- **All** visible UI text—navigation, page titles, table headers, button labels, badges, validation errors, toasts, and empty states—must be natural, concise Vietnamese tailored to plastic-store operations.
- Format numbers, quantities, VND currency, and dates exclusively via `Intl.NumberFormat('vi-VN')` and `Intl.DateTimeFormat('vi-VN')` (never hand-concatenate dots/commas).
- Use consistent terminology across every screen (see glossary in [references/design-tokens-and-vi.md](./references/design-tokens-and-vi.md)).
- Keep table numeric columns **right-aligned** with `tabular-nums` so decimals and totals line up cleanly.

### 4. Accessibility (WCAG 2.1 AA)
- Maintain minimum `4.5:1` contrast for normal text and `3:1` for large text/UI controls.
- Use semantic HTML (`<main>`, `<nav>`, `<table>`, `<thead>`, `<th scope="col">`, `<button type="button">`, `<label htmlFor="...">`).
- Never rely on color alone for status (pair badge colors with Vietnamese text and/or icons: *Sắp hết*, *Hết hàng*, *Đã ghi sổ*).
- Ensure full keyboard support: logical tab order, visible focus rings, `Escape` closes modals/drawers, focus returns to trigger on close, and dialogs trap focus (`role="dialog"` / native `<dialog>` / Radix primitive if already installed).
- Provide `aria-label` on icon-only buttons and `aria-live="polite"` for toast/status announcements.

### 5. Data Tables, Search & Filtering
- Keep tables crisp: sticky headers on long scrolls, clear sort indicators (`aria-sort`), explicit pagination controls with total count, and row-level actions grouped cleanly.
- Provide **debounced** search (e.g., ~250–300ms) supporting SKU code and Vietnamese product names (normalize accents/diacritics when client-filtering small sets like ~50 SKUs, or use Postgres `unaccent`/trigram when querying server-side). Barcode search is not required for MVP.
- Sync active search, filter, sort, and page parameters to **URL search params** so staff can refresh or share filtered views.
- Include a visible *Xóa bộ lọc* action whenever any filter is active.

### 6. Forms & Modal Dialogs
- Use **full pages** for multi-line receiving/issuing/stocktake documents (easier on both desktop and mobile) and **modals/slide-over drawers** only for quick CRUD (units, suppliers, editing SKU metadata, confirmation prompts).
- Display inline Vietnamese field errors directly beneath inputs linked via `aria-describedby`.
- Require an explicit **confirmation dialog** (explaining consequences + mandatory reason field) before irreversible/auditable actions such as reversing a posted document or cancelling a draft.
- Warn users before closing a modal or leaving a form with unsaved changes.

## Recommended Practices

- Show both base-unit quantity (primary truth) and optional packaging hint (e.g., `245 cái` / `≈ 12 thùng + 5 cái`) subtly beneath the figure.
- Use realistic skeleton loaders matching table/card dimensions to minimize layout shift (CLS).
- Keep KPI dashboard cards focused on actionable store metrics (*Sắp hết hàng*, *Phiếu nháp chờ ghi sổ*, *Nhập hôm nay*, *Xuất hôm nay*).

## References

- [references/design-tokens-and-vi.md](./references/design-tokens-and-vi.md) — Tailwind CSS v4 `@theme` tokens, Vietnamese plastic-store glossary, status badge mapping, and `vi-VN` formatting helpers.

## Verification Checklist

- [ ] No hardcoded magic hex colors; UI uses semantic Tailwind v4 tokens.
- [ ] Desktop and `390px` mobile viewports render without horizontal overflow; touch targets are `>= 44px`.
- [ ] All visible copy is natural Vietnamese matching the PlastiStock glossary; numbers/dates use `vi-VN` `Intl`.
- [ ] Numeric columns use `text-right tabular-nums`; statuses pair color with text.
- [ ] Modals/drawers trap focus, close on `Escape`, and return focus to their trigger.
- [ ] Search/filter/page state syncs with URL params and supports quick reset.
