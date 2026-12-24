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

## Chính sách quyền truy cập MVP (Cập nhật theo Business Baseline)

Hệ thống phục vụ **1 kho vật lý**, **~50 mã hàng (SKU)**, **2 tài khoản có quyền nghiệp vụ ngang nhau** (đã loại bỏ mô hình phân cấp `OWNER`/`MANAGER`/`STAFF`):

- Cả 2 tài khoản đang hoạt động (`is_active = true`) đều có quyền: quản lý sản phẩm/danh mục/khách hàng/nhà cung cấp, nhập/xuất/bán hàng/điều chỉnh tồn kho, quản lý công nợ phải thu/phải trả, xem báo cáo và đảo các chứng từ hợp lệ.
- Quyền truy cập vẫn được kiểm soát chặt chẽ bằng **Supabase Auth + PostgreSQL RLS + RPC**. Người dùng chưa đăng nhập (`anon`) hoặc bị vô hiệu hóa không có quyền truy cập, và không được ghi trực tiếp vào `inventory_balances`, `inventory_ledger` hay `audit_logs`.
- Mọi thay đổi quan trọng đều ghi nhật ký kiểm toán (`audit_logs`: `actor_id`, hành động, thực thể, thời gian, `before_data`/`after_data`).

Chi tiết yêu cầu nghiệp vụ xem tại [docs/business-requirements.md](docs/business-requirements.md). Chi tiết thiết kế CSDL, ERD, ma trận RLS và hợp đồng RPC xem tại [docs/database/schema-proposal.md](docs/database/schema-proposal.md).

## Cấu hình môi trường

1. Sao chép tệp mẫu biến môi trường:
   ```bash
   cp .env.example .env.local
   ```
2. Điền `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` (khóa công khai anon/publishable key) từ dự án Supabase.
   > **Tuyệt đối không** đưa `SUPABASE_SERVICE_ROLE_KEY` hoặc secret key vào biến `VITE_*` hay mã nguồn client.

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
