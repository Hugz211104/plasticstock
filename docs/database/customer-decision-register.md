# PlastiStock — Customer Decision Register

> **Purpose**: Tracks formal customer approval for the **6 MVP business defaults** plus **3-role operational governance** before production rollout.
> **Status**: **APPROVED** on `2026-12-25` by store owner / product owner. Official migrations are published under `supabase/migrations/`.

| ID | Decision Area | Approved Policy | Approval Status | Customer Feedback | Date Approved | Related Database / Migration / RPC Impact |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **D-01** | **Discounts** | Line-level discounts only: either fixed VND amount (`fixed_vnd`) or percentage (`percent`, 0–100). **No** document-level discount in MVP. | `APPROVED` | Confirmed | `2026-12-25` | `202612250003`: `stock_document_items`; `202612250005`: `post_stock_document`. |
| **D-02** | **Purchase Cost & COGS** | Track **Weighted Average Cost (WAC)** in base units with `inventory_value bigint` as source of truth; snapshot `unit_cost_snapshot` & `cogs_total_snapshot` at sale posting so historical profit stays stable. | `APPROVED` | Confirmed | `2026-12-25` | `202612250003`: `inventory_balances`, `stock_document_items`, `inventory_ledger`; `202612250005`: WAC logic. |
| **D-03** | **Credit Sales** | Require a **named customer (`customer_id`)** for any unpaid or partially paid sale (`payment_status in ('unpaid','partial')`). Walk-in (`customer_id IS NULL`) allowed only for fully paid cash sales. | `APPROVED` | Confirmed | `2026-12-25` | `202612250003`: `CHECK` on `stock_documents`; `202612250005`: `post_stock_document`. |
| **D-04** | **Payment Reversal & Refunds** | Append-only `payments` ledger with explicit reversal/refund entries (`reverses_payment_id UNIQUE`). Document reversal accounts for **all linked payments** and prevents duplicate refunds. | `APPROVED` | Confirmed | `2026-12-25` | `202612250003`: `payments`; `202612250005`: `record_payment`, `reverse_payment`, `reverse_stock_document`. |
| **D-05** | **Printing** | **Thermal receipt 80mm** layout in MVP; A4 reports as secondary follow-up. | `APPROVED` | Confirmed | `2026-12-25` | Frontend 80mm thermal print stylesheet & component in POS. |
| **D-06** | **Quantities & Precision** | Store quantities as `numeric(18,3)` and conversion factors as `numeric(18,6)`. Enforce **integer quantities** for countable packaging units (`allow_fractional = false`); allow fractions only when explicitly configured. | `APPROVED` | Confirmed | `2026-12-25` | `202612250002`, `202612250003`, `202612250005`. |
| **D-07** | **3-Role Account Governance** | Enforce **3 roles (`ADMIN`, `SALES`, `WAREHOUSE`)** via PostgreSQL RLS & RPCs. `ADMIN` can manage roles/activation for other staff via in-app UI (`admin_update_user_profile`), while self-demotion/self-deactivation is blocked at DB trigger level. | `APPROVED` | Upgraded from 2 equal accounts to 3-role small-business RBAC | `2026-12-25` | `202612250001`: `user_profiles.role`, `guard_user_profile_update`; `202612250004`: 3-role RLS; `202612250005`: role-checked RPCs. |

## Sign-Off Checklist

- [x] Customer confirmed **D-01** through **D-06**.
- [x] Customer confirmed **D-07** (3-role RBAC: `ADMIN` / `SALES` / `WAREHOUSE`).
- [x] Promoted audited SQL drafts to `supabase/migrations/202612250001`–`202612250005`.
