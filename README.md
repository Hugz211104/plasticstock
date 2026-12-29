# PlastiStock — Plastic Store Inventory Management System

PlastiStock là hệ thống quản lý tồn kho hiện đại dành cho cửa hàng kinh doanh sản phẩm nhựa (ống nhựa, màng PE, túi HDPE, hộp PP, phụ kiện), ưu tiên độ chính xác tồn kho, lịch sử xuất nhập tồn bất biến và phân quyền chặt chẽ tại tầng cơ sở dữ liệu PostgreSQL.

## Kiến trúc & Công nghệ

- **Frontend**: React 19, TypeScript (strict mode), Vite, React Router v7, Tailwind CSS v4
- **State & Forms**: TanStack Query v5, React Hook Form, Zod v4 (`@hookform/resolvers`)
- **UI & Charts**: Lucide React, Recharts (giao diện mặc định tiếng Việt `vi-VN`)
- **Backend / Database**: Supabase (PostgreSQL + Auth + RLS + Atomic PL/pgSQL RPCs)
- **Testing & Quality**: Vitest, React Testing Library, ESLint 10, `tsc -b`

## Cấu trúc thư mục

```text
.agents/                 # Thư viện Agent Skills & Project Standards (Antigravity)
docs/database/           # Thiết kế lược đồ DB, ERD, RBAC, hợp đồng RPC & kế hoạch migration
public/                  # Tài nguyên tĩnh & Cloudflare Pages _headers
src/
  app/
    providers/           # AppProviders, AuthProvider (server-verified getUser)
    router/              # AppRouter, ProtectedRoute, RoleGuard
  components/
    ui/                  # Button, Input, Card, Badge
    layout/              # AppShell, Sidebar, Header, navigation
    common/              # DataTable, LoadingState, ErrorState, EmptyState, ErrorBoundary
  features/              # auth, dashboard, products, categories, suppliers, inventory, receipts, issues, reports, users
  hooks/                 # useAuth
  lib/                   # env (Zod v4), supabase client, queryClient, errors
  types/                 # auth, database.types (nền tảng trước codegen)
  utils/                 # cn, format (vi-VN / Asia/Ho_Chi_Minh)
supabase/                # migrations/, functions/, tests/ (chờ Phase 2 + Docker/Supabase CLI)
tests/                   # Bộ kiểm thử Vitest & React Testing Library
```

## Chính sách phân quyền 3 vai trò (RBAC)

Hệ thống phục vụ **1 kho vật lý** với **3 vai trò phân quyền chặt tại cả giao diện lẫn PostgreSQL RLS/RPC**:

- **`ADMIN` (Quản trị viên):** Toàn quyền quản lý sản phẩm, bảng giá, POS, nhập/xuất/kiểm kê kho, sổ quỹ, báo cáo lãi lỗ, thông tin cửa hàng (`store_settings`), nhân sự và nhật ký kiểm toán.
- **`SALES` (Nhân viên bán hàng):** Bán hàng POS đa tab, in hóa đơn nhiệt 80mm, xem tồn kho và giá bán, quản lý khách hàng/công nợ, trả hàng lẻ và sổ quỹ. Không sửa giá vốn/giá bán, không nhập/xuất/điều chỉnh kho hay xem báo cáo lợi nhuận.
- **`WAREHOUSE` (Nhân viên kho):** Quản lý danh mục/nhà cung cấp, nhập kho theo thùng, xuất kho, kiểm kê/điều chỉnh quy đổi và trả hàng NCC. Không bán hàng POS hay xem báo cáo doanh thu/lợi nhuận.

Người dùng chưa đăng nhập (`anon`) hoặc bị vô hiệu hóa không có quyền truy cập, và không vai trò nào được ghi trực tiếp vào `inventory_balances`, `inventory_ledger` hay `audit_logs`. Mọi thay đổi quan trọng đều ghi nhật ký kiểm toán (`audit_logs`: `actor_id`, hành động, thực thể, thời gian, `before_data`/`after_data`).

Chi tiết yêu cầu nghiệp vụ xem tại [docs/business-requirements.md](docs/business-requirements.md). Chi tiết thiết kế CSDL, ERD, ma trận RLS và hợp đồng RPC xem tại [docs/database/schema-proposal.md](docs/database/schema-proposal.md).

## Cấu hình môi trường & White-label

1. Sao chép tệp mẫu biến môi trường:
   ```bash
   cp .env.example .env.local
   ```
2. Điền `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` (khóa công khai anon/publishable key) từ dự án Supabase.
   > **Tuyệt đối không** đưa `SUPABASE_SERVICE_ROLE_KEY` hoặc secret key vào biến `VITE_*` hay mã nguồn client.
3. *(Tùy chọn)* Tùy biến thương hiệu trước khi đăng nhập bằng các biến `VITE_BRAND_NAME`, `VITE_BRAND_SHORT`, `VITE_BRAND_TAGLINE`, `VITE_BRAND_HEADLINE`, `VITE_BRAND_ADDRESS`, `VITE_BRAND_PHONE`, `VITE_BRAND_EMAIL_PLACEHOLDER`, `VITE_BRAND_RECEIPT_FOOTER`, `VITE_BRAND_FILE_PREFIX`. Sau khi đăng nhập, thông tin hiển thị và in hóa đơn 80mm được ưu tiên đọc từ bảng `public.store_settings` (Admin tự chỉnh trong **Nhân sự & Kiểm toán → Thông tin cửa hàng**).
4. *(Khuyến nghị production)* Thiết lập secret `ALLOWED_ORIGIN` trên Supabase Edge Function `admin-create-user` (ví dụ `https://your-domain.pages.dev`) để giới hạn CORS thay vì `*`.

## Lệnh phát triển

```bash
npm install          # Cài đặt thư viện & tạo package-lock.json
npm run dev          # Chạy máy chủ phát triển Vite
npm run typecheck    # Kiểm tra kiểu TypeScript strict mode
npm run lint         # Kiểm tra ESLint
npm run test         # Chạy kiểm thử Vitest
npm run build        # Biên dịch và đóng gói production (dist/)
```

*(Trên Windows PowerShell khi bị chặn execution policy với `npm.ps1`, dùng `npm.cmd` thay cho `npm`.)*

---

## System Architecture & Engineering Trade-offs

```mermaid
flowchart LR
    subgraph FE["Frontend SPA (Cloudflare Pages)"]
        UI["React 19 + TypeScript + Tailwind v4"]
        RQ["TanStack Query v5 + Zod v4"]
        UI --> RQ
    end

    subgraph SB["Supabase Backend & PostgreSQL"]
        AUTH["Supabase Auth (server-verified getUser)"]
        RLS["3-Role RLS (ADMIN / SALES / WAREHOUSE)"]
        RPC["Atomic PL/pgSQL RPC (post_stock_document)"]
        LOCK["Row Locking (ORDER BY sku_id FOR UPDATE) + Idempotency Key"]
        DB[("PostgreSQL (inventory_balances, inventory_ledger, audit_logs, store_settings)")]
        EF["Edge Function (admin-create-user + HMAC SVG CAPTCHA)"]

        AUTH --> RLS
        RLS --> RPC
        RPC --> LOCK
        LOCK --> DB
        EF --> AUTH
        EF --> DB
    end

    RQ --> AUTH
    RQ --> RLS
    RQ --> EF
    UI --> QR["VietQR Dynamic Image API"]
    UI --> PRT["80mm Thermal Receipt Print"]
```

### Architecture Decisions & Trade-offs

| Decision | Why Chosen | Trade-off & Mitigation |
| --- | --- | --- |
| **Atomic PL/pgSQL RPC + 3-Role RLS over a custom REST backend** | Guarantees stock deduction, Weighted Average Cost (WAC), ledger append, payment, and audit log commit inside one ACID transaction directly in PostgreSQL, eliminating an extra API server to host and maintain. | Business logic lives in SQL migrations rather than TypeScript services; mitigated by strict versioned migrations (`supabase/migrations/`), `ORDER BY sku_id FOR UPDATE` deadlock prevention, and `claim_idempotency_key` against double-clicks. |
| **Weighted Average Cost (WAC) over FIFO** | Fits fast-moving disposable goods where physical batches are rarely tracked separately and store owners care about real-time gross margin per SKU. | Cannot report exact per-batch expiry or purchase-lot profit; mitigated by storing immutable cost snapshots on every posted line in `inventory_ledger`. |
| **Single-tenant White-label (`store_settings` + `VITE_BRAND_*`) over Multi-tenant SaaS** | Keeps database queries, RLS policies, and turnkey store handoffs simple and rock-solid with zero risk of cross-store data leaks for dedicated deployments. | One Supabase project per customer store; ideal for turnkey sales, and documented clearly as a future boundary if migrating to shared SaaS. |
| **Server-signed HMAC SVG CAPTCHA in Edge Function** | Protects Admin staff creation without third-party tracking scripts or external CAPTCHA vendor fees. | Less resistant to advanced OCR bots than Cloudflare Turnstile; acceptable because the endpoint is already restricted to authenticated active `ADMIN` JWTs. |
