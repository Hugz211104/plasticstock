# PlastiStock — Business Requirements Baseline

> **Status**: Officially confirmed baseline (supersedes earlier multi-warehouse and `OWNER`/`MANAGER`/`STAFF` hierarchy assumptions).

## 1. Business Profile

| Attribute | Confirmed Decision |
| :--- | :--- |
| Physical warehouses | **1** physical store/warehouse (single location). |
| User accounts | **2** authorized user accounts. |
| Permission model | **Equal business permissions** for both active accounts. |
| Access mode | Online via desktop and mobile browsers (responsive web app). |
| Catalog size | Approximately **50 product SKUs**. |
| Barcode scanning | **Not required** (out of scope). |
| Legacy Excel import | **Not required** (out of scope). |

## 2. Unit-of-Measure & Conversion Rules

- **Inventory storage**: Stock quantities are always stored and summed in each product's **base unit** (e.g., *cái*).
- **Purchasing**: Goods are received by **carton** (*thùng*).
- **Sales**: Goods may be sold by **carton** (*thùng*), **pack** (*gói/bịch/bó*), or **individual item** (*cái*).
- **Per-product conversion factors**: Every product/SKU defines its own configurable conversion factors to the base unit. Never assume a single global packaging structure across all products.
  - Example (varies per product):
    - `1 thùng` = `100 cái` (`factor_to_base = 100`)
    - `1 gói` = `10 cái` (`factor_to_base = 10`)
    - `1 cái` = `1 cái` (`factor_to_base = 1`)
- **Immutability**: A SKU's `base_unit_id` cannot be changed after its first ledger movement.

## 3. Independent Selling Prices & Transaction Snapshots

- Each sales unit configured on a product has its **own independent selling price** (in VND, integer `bigint`).
  - Example:
    - Carton (*thùng*): `500,000 VND`
    - Pack (*gói*): `55,000 VND`
    - Individual item (*cái*): `6,000 VND`
- **Never** derive or auto-calculate a unit's selling price from the base-unit price.
- **Historical snapshots**: When a transaction line is posted, persist immutable snapshots of:
  1. Product name (`product_name_snapshot`)
  2. SKU code (`sku_code_snapshot`)
  3. Unit name (`unit_name_snapshot`)
  4. Conversion factor (`conversion_factor_snapshot`)
  5. Selling / unit price (`unit_price_snapshot`)
  6. Quantity (`entered_quantity` and `base_quantity`)
  7. Discount (`discount_amount`)
  8. Line total (`line_total`)
- Changing a product's name, packaging conversion factor, or selling price later **must never** alter historical transactions, invoices, or reports.

## 4. Equal User Permissions & Auditability

- The legacy `OWNER` / `MANAGER` / `STAFF` hierarchy is **removed** from the business authorization model.
- Both active authenticated accounts share equal business permissions:
  - Manage products, categories, units, conversion factors, and independent selling prices.
  - Manage customers and suppliers.
  - Receive inventory (*phiếu nhập*), issue inventory (*phiếu xuất*), sell products (*bán hàng*), and perform stock adjustments (*kiểm kê / điều chỉnh*).
  - Manage customer receivables (*công nợ phải thu*) and supplier payables (*công nợ phải trả*) including payments.
  - View dashboards, ledger history, reconciliation, and reports.
  - Cancel drafts and reverse eligible posted transactions (with mandatory reason).
- **Authentication & security remain strict**:
  - Unauthenticated (`anon`) visitors and deactivated accounts (`is_active = false`) have **zero** access.
  - Equal business permissions do **not** mean unrestricted direct table writes (`inventory_balances`, `inventory_ledger`, and `audit_logs` remain DB-RPC-only).
  - Never expose `service_role` or secret keys in frontend code or `VITE_*`.
- **Mandatory audit logs**: Record every material change with:
  - User ID (`actor_id`)
  - Action (`action`)
  - Entity type (`entity_type`)
  - Entity ID (`entity_id`)
  - Timestamp (`created_at`)
  - Relevant `before_data` and `after_data` JSONB payloads.

## 5. Inventory Accounting Invariants

- Keep core identifiers: `stock_documents`, `inventory_balances`, `inventory_ledger`, `post_stock_document`, `reverse_stock_document`.
- All stock-changing operations execute atomically in a single PostgreSQL transaction.
- No direct frontend writes to `inventory_balances` or `inventory_ledger`.
- Negative stock is **prevented** by both RPC validation and DB `CHECK (quantity_on_hand >= 0)` unless an explicit future policy change approves otherwise.
- Posted documents and ledger entries are immutable; mistakes are corrected via compensating reversal documents.

## 6. Out of Scope (MVP)

- Multi-warehouse transfers or per-warehouse balances.
- Hierarchical role management UI (`OWNER` / `MANAGER` / `STAFF`).
- Barcode generation or scanner integration.
- Legacy Excel/CSV bulk import.

## 7. Proposed MVP Defaults (Pending Customer Confirmation)

> [!IMPORTANT]
> The six items below are **PROPOSED** defaults prepared for Phase 2 database design. They are **not yet approved** by the customer and must be confirmed before executing production migrations.

| # | Decision Area | Status | Proposed MVP Default |
| :--- | :--- | :--- | :--- |
| 1 | **Discounts** | `PROPOSED` | Line-level discounts only, supporting either **fixed VND amount** (`fixed_vnd`) or **percentage** (`percent`). **No** document-level discount in MVP. |
| 2 | **Purchase Cost & COGS** | `PROPOSED` | Track **Weighted Average Cost (WAC)** in base units. Snapshot cost of goods sold (`unit_cost_snapshot`, `cogs_total_snapshot`) at sale posting time so historical profit reports remain stable when purchase costs change later. |
| 3 | **Credit Sales** | `PROPOSED` | A **named customer (`customer_id`) is required** for any unpaid or partially paid sale. Fully paid cash sales may use walk-in customers (`customer_id IS NULL`). |
| 4 | **Payment Reversal & Refunds** | `PROPOSED` | **Append-only** payment ledger with explicit payment reversal/refund entries (`reverses_payment_id`). Document reversal must account for **all linked payments** and enforce **duplicate refund prevention**. |
| 5 | **Printing** | `PROPOSED` | **Thermal receipt 80mm** layout in MVP. **A4 reports** are a secondary follow-up feature. |
| 6 | **Quantities & Precision** | `PROPOSED` | Store quantities as `numeric(18, 3)` and conversion factors as `numeric(18, 6)`. Enforce **integer quantities** for countable packaging units (`allow_fractional = false`); allow fractional quantities **only** for explicitly configured products (`allow_fractional = true`). |
