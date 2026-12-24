import { useState } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  FlaskConical,
  LayoutDashboard,
  LogIn,
  Menu,
  Package,
  RotateCcw,
  ShoppingCart,
  UserCheck,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/utils/cn';
import { useDemo } from '@/features/demo/useDemo';
import { DEMO_ACCOUNTS, type DemoRole } from '@/features/demo/types';

interface DemoNavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end: boolean;
  allowedRoles: readonly DemoRole[];
}

const DEMO_NAV: readonly DemoNavItem[] = [
  { to: '/demo', label: 'Tổng quan', icon: LayoutDashboard, end: true, allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/demo/products', label: 'Sản phẩm (50 SKU)', icon: Package, end: false, allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/demo/pos', label: 'Bán hàng (POS)', icon: ShoppingCart, end: false, allowedRoles: ['ADMIN', 'SALES'] },
  { to: '/demo/inventory', label: 'Kho & Sổ kho', icon: Boxes, end: false, allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/demo/reports', label: 'Báo cáo lãi lỗ', icon: BarChart3, end: false, allowedRoles: ['ADMIN'] },
];

export function DemoLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { state, activeAccount, setActiveRole, resetDemo } = useDemo();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const visibleNav = DEMO_NAV.filter((item) => item.allowedRoles.includes(state.activeRole));

  const handleSwitchRole = (nextRole: DemoRole) => {
    setActiveRole(nextRole);
    const currentItem = DEMO_NAV.find((item) =>
      item.end ? pathname === item.to : pathname.startsWith(item.to),
    );
    if (currentItem && !currentItem.allowedRoles.includes(nextRole)) {
      const target = DEMO_ACCOUNTS.find((a) => a.role === nextRole)?.defaultPath ?? '/demo';
      void navigate(target);
    }
  };

  const handleReset = () => {
    if (window.confirm('Khôi phục toàn bộ dữ liệu Demo về trạng thái ban đầu (50 sản phẩm mẫu)?')) {
      resetDemo();
    }
  };

  const navContent = (onClick?: () => void) => (
    <div className="flex h-full flex-col bg-rail">
      <div className="flex h-16 items-center gap-3 border-b border-border px-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-panel-dark text-white">
          <FlaskConical className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight text-ink">PlastiStock</p>
          <p className="truncate font-mono text-[10px] uppercase tracking-wider text-warning">Demo · 3 vai trò</p>
        </div>
      </div>

      {/* Role switcher in sidebar */}
      <div className="border-b border-border p-3 space-y-1.5">
        <p className="px-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Đổi tài khoản Demo
        </p>
        <div className="grid gap-1">
          {DEMO_ACCOUNTS.map((acc) => {
            const isCurrent = acc.role === state.activeRole;
            return (
              <button
                key={acc.role}
                type="button"
                onClick={() => {
                  handleSwitchRole(acc.role);
                  onClick?.();
                }}
                className={cn(
                  'flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                  isCurrent
                    ? 'border-primary bg-primary-soft font-semibold text-primary'
                    : 'border-transparent bg-surface/60 text-ink-muted hover:border-border hover:bg-surface hover:text-ink',
                )}
              >
                <span className="truncate">{acc.label}</span>
                {isCurrent && <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>

      <nav aria-label="Điều hướng Demo" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onClick}
              className={({ isActive }) =>
                cn(
                  'relative flex min-h-10 items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors duration-150',
                  isActive
                    ? 'bg-surface font-semibold text-primary border border-border before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r before:bg-primary'
                    : 'font-medium text-ink-muted hover:bg-surface/60 hover:text-ink border border-transparent',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-border p-4">
        <Button variant="outline" size="sm" className="w-full" onClick={handleReset}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Khôi phục dữ liệu mẫu
        </Button>
        <Link
          to="/login"
          className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium text-ink-muted hover:bg-surface/60 hover:text-ink transition-colors"
        >
          <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
          Về trang đăng nhập thật
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64 lg:border-r lg:border-border print:hidden">
        {navContent()}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Menu Demo">
          <div className="fixed inset-0 bg-ink/40" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-rail shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Đóng menu"
              className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-md text-ink-muted hover:bg-surface"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            {navContent(() => setMobileOpen(false))}
          </div>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-64 print:pl-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning-soft px-4 py-2 text-xs text-warning sm:px-6 print:hidden">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            DỮ LIỆU DEMO — Lưu cục bộ trên trình duyệt (localStorage), không kết nối Supabase và không đồng bộ nhiều thiết bị.
          </p>
          <Badge tone="warning">DEMO MODE</Badge>
        </div>

        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur-xs sm:px-6 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Mở menu điều hướng"
              className="flex h-10 w-10 items-center justify-center rounded-md border border-border lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{activeAccount.name}</p>
              <p className="hidden truncate text-[11px] text-ink-muted md:block">{activeAccount.shortDesc}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Chuyển nhanh vai trò Demo"
              value={state.activeRole}
              onChange={(e) => handleSwitchRole(e.target.value as DemoRole)}
              className="min-h-9 rounded-md border border-border-strong bg-rail px-2.5 text-xs font-semibold text-ink focus:border-primary focus:outline-none"
            >
              {DEMO_ACCOUNTS.map((acc) => (
                <option key={acc.role} value={acc.role}>
                  {acc.label}
                </option>
              ))}
            </select>
            <Button variant="ghost" size="sm" onClick={handleReset} className="hidden sm:inline-flex">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Đặt lại
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
