import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  LayoutDashboard,
  Package,
  ReceiptText,
  ShoppingCart,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { NAV_ITEMS } from '@/components/layout/navigation';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/utils/cn';
import type { UserRole } from '@/types/auth';

interface MobileTab {
  to: string;
  label: string;
  icon: LucideIcon;
}

const MOBILE_TABS_BY_ROLE: Record<UserRole, readonly MobileTab[]> = {
  WAREHOUSE: [
    { to: '/inventory', label: 'Tồn kho', icon: Boxes },
    { to: '/receipts', label: 'Nhập kho', icon: ArrowDownToLine },
    { to: '/issues', label: 'Xuất kho', icon: ArrowUpFromLine },
    { to: '/products', label: 'Sản phẩm', icon: Package },
  ],
  SALES: [
    { to: '/pos', label: 'Bán POS', icon: ShoppingCart },
    { to: '/orders', label: 'Đơn hàng', icon: ReceiptText },
    { to: '/inventory', label: 'Tồn kho', icon: Boxes },
    { to: '/customers', label: 'Công nợ', icon: UserCheck },
  ],
  ADMIN: [
    { to: '/', label: 'Tổng quan', icon: LayoutDashboard },
    { to: '/pos', label: 'Bán POS', icon: ShoppingCart },
    { to: '/inventory', label: 'Tồn kho', icon: Boxes },
    { to: '/receipts', label: 'Nhập kho', icon: ArrowDownToLine },
  ],
};

export function AppShell() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { profile } = useAuth();
  const { pathname } = useLocation();

  const currentNav = NAV_ITEMS.find((item) =>
    item.to === '/' ? pathname === '/' : pathname.startsWith(item.to),
  );

  const mobileTabs = profile?.role ? MOBILE_TABS_BY_ROLE[profile.role] : [];

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <Sidebar
        role={profile?.role}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-h-screen flex-col lg:pl-64 print:pl-0">
        <div
          role="status"
          className="border-b border-warning/30 bg-warning-soft px-4 py-2 text-center text-xs font-medium text-warning print:hidden"
        >
          Web đang trong trạng thái demo — mọi dữ liệu sẽ được đặt lại sau khi chính thức hoạt động.
        </div>

        <Header
          title={currentNav?.label ?? 'Song Nguyên'}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-24 sm:px-6 lg:py-6 lg:pb-6 print:max-w-none print:p-0">
          <Outlet />
        </main>
      </div>

      {/* Thumb-friendly mobile bottom bar for warehouse & counter staff */}
      {mobileTabs.length > 0 && (
        <nav
          aria-label="Điều hướng nhanh trên điện thoại"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border bg-surface/98 backdrop-blur-xs lg:hidden print:hidden"
        >
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors',
                    isActive ? 'text-primary font-semibold bg-primary-soft/40' : 'text-ink-muted',
                  )
                }
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </NavLink>
            );
          })}
        </nav>
      )}
    </div>
  );
}
