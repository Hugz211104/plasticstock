# Design Tokens & Vietnamese Localization Reference

## 1. Tailwind CSS v4 `@theme` Baseline (`src/index.css`)

```css
@import "tailwindcss";

@theme {
  /* Surfaces & neutrals */
  --color-canvas: #f8fafc;
  --color-surface: #ffffff;
  --color-surface-muted: #f1f5f9;
  --color-border: #e2e8f0;
  --color-ink: #0f172a;
  --color-ink-muted: #475569;

  /* Brand (clean industrial blue-teal suited to warehouse SaaS) */
  --color-primary: #0f766e;
  --color-primary-hover: #0d9488;
  --color-primary-soft: #ccfbf1;

  /* Semantic statuses */
  --color-success: #15803d;
  --color-success-soft: #dcfce7;
  --color-warning: #b45309;
  --color-warning-soft: #fef3c7;
  --color-danger: #b91c1c;
  --color-danger-soft: #fee2e2;
  --color-info: #1d4ed8;
  --color-info-soft: #dbeafe;

  /* Typography */
  --font-sans: "Inter", "Be Vietnam Pro", system-ui, -apple-system, sans-serif;
}
```

Ensure the chosen font includes full Vietnamese diacritics (`Be Vietnam Pro` or `Inter` with `vietnamese` subset).

## 2. Vietnamese Terminology Glossary

Use these exact labels consistently across the app:

| Domain Concept | Vietnamese Label | Avoid Mixing With |
| :--- | :--- | :--- |
| Inventory / Stock | `Tồn kho` | `Kho hàng` (use for warehouse entity) |
| Warehouse | `Kho hàng` | `Tồn kho` |
| Product / SKU | `Sản phẩm` / `Mã hàng (SKU)` | `Vật tư` (unless industry-specific) |
| Unit of Measure (Base / Entry) | `Đơn vị tính` (`Đơn vị cơ bản`) | `ĐVT` alone on forms (ok in tight tables) |
| Conversion Factor | `Hệ số quy đổi` | `Tỷ lệ` |
| Receiving Document (`receive`) | `Phiếu nhập` | `Nhập hàng` (button verb ok) |
| Issuing Document (`issue`) | `Phiếu xuất` | `Xuất hàng` (button verb ok) |
| Sales Document (`sale`) | `Phiếu bán hàng` | `Bán hàng` (button verb ok) |
| Stock Adjustment (`adjust`) | `Phiếu điều chỉnh` / `Kiểm kê` | `Sửa tồn` |
| Reversal Document (`reversal`) | `Phiếu đảo` | `Xóa phiếu` |
| Inventory Ledger | `Sổ kho` / `Lịch sử xuất nhập tồn` | `Log` |
| Reconciliation | `Đối soát tồn kho` | `Check kho` |
| Supplier | `Nhà cung cấp` | `NCC` alone on headers |
| Customer | `Khách hàng` | `KH` alone on headers |
| Receivables / Payables | `Công nợ phải thu` / `Công nợ phải trả` | `Nợ` alone |
| Payment | `Thanh toán` / `Thu tiền` / `Trả tiền` | `Pay` |
| Units (Carton / Pack / Item) | `Thùng` / `Gói` / `Cái` | Hardcoded global factors |
| Post Document | `Ghi sổ` | `Lưu` (save draft = `Lưu nháp`) |
| Reverse Document | `Đảo phiếu` | `Xóa` |
| Cancel Draft | `Hủy nháp` | `Xóa vĩnh viễn` |
| Audit Log | `Nhật ký thao tác` | `Log` |

## 3. Status Badge Mapping

| Entity Status | Label | Semantic Style |
| :--- | :--- | :--- |
| `draft` | `Nháp` | `bg-surface-muted text-ink-muted` |
| `posted` | `Đã ghi sổ` | `bg-success-soft text-success` |
| `cancelled` | `Đã hủy` | `bg-danger-soft text-danger` |
| `reversed` | `Đã đảo` | `bg-warning-soft text-warning` |
| Stock = `0` | `Hết hàng` | `bg-danger-soft text-danger` |
| Stock `<= min_stock_level` | `Sắp hết` | `bg-warning-soft text-warning` |
| Stock `> min_stock_level` | `Đủ hàng` | `bg-success-soft text-success` |

## 4. `vi-VN` Formatting Helpers

```ts
const numberFormatter = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 4,
});

const vndFormatter = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

export const formatQty = (value: number): string => numberFormatter.format(value);
export const formatVnd = (value: number): string => vndFormatter.format(value);
export const formatDateTime = (iso: string | Date): string =>
  dateTimeFormatter.format(typeof iso === 'string' ? new Date(iso) : iso);
```

Always specify `timeZone: 'Asia/Ho_Chi_Minh'` for store business timestamps so reports match local operating days regardless of viewer browser settings.
