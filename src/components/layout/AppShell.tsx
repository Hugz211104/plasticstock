import { useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { NAV_ITEMS } from '@/components/layout/navigation';
import { useAuth } from '@/hooks/useAuth';

export function AppShell() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { profile } = useAuth();
  const { pathname } = useLocation();

  const currentNav = NAV_ITEMS.find((item) =>
    item.to === '/' ? pathname === '/' : pathname.startsWith(item.to),
  );

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <Sidebar
        role={profile?.role}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-h-screen flex-col lg:pl-64 print:pl-0">
        <Header
          title={currentNav?.label ?? 'PlastiStock'}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 print:max-w-none print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
