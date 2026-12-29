import { useEffect } from 'react';
import { NavLink } from 'react-router';
import { X } from 'lucide-react';
import { cn } from '@/utils/cn';
import { hasAnyRole, type UserRole } from '@/types/auth';
import { NAV_ITEMS, NAV_SECTIONS, type NavItem } from '@/components/layout/navigation';
import { BRAND } from '@/lib/branding';
import { useStoreSettings } from '@/hooks/useStoreSettings';

interface SidebarProps {
  role: UserRole | null | undefined;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const SECTION_ORDER: readonly NavItem['section'][] = ['overview', 'sales', 'catalog', 'warehouse', 'admin'];

function SidebarContent({
  role,
  onNavigate,
}: {
  role: UserRole | null | undefined;
  onNavigate?: () => void;
}) {
  const visibleItems = NAV_ITEMS.filter((item) => hasAnyRole(role, item.allowedRoles));
  const { storeName, storeShortCode, storePhone, storeAddress } = useStoreSettings();

  return (
    <div className="flex h-full flex-col bg-rail">
      <div className="flex h-16 items-center gap-3 border-b border-border bg-panel-dark px-5 text-white">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-brand-gold/80 bg-brand-red text-xs font-bold tracking-tight text-white">
          {storeShortCode}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight text-white">{storeName}</p>
          <p className="truncate font-mono text-[10px] uppercase tracking-wider text-emerald-200/80">{BRAND.tagline}</p>
        </div>
      </div>

      <nav aria-label="Điều hướng chính" className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {SECTION_ORDER.map((sectionKey) => {
          const items = visibleItems.filter((item) => item.section === sectionKey);
          if (items.length === 0) return null;

          return (
            <div key={sectionKey} className="space-y-1">
              <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {NAV_SECTIONS[sectionKey]}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.to === '/'}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            'relative flex min-h-10 items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors duration-150',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                            isActive
                              ? 'bg-surface font-semibold text-primary border border-border before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r before:bg-primary'
                              : 'font-medium text-ink-muted hover:bg-surface/60 hover:text-ink border border-transparent',
                          )
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {(storePhone || storeAddress) && (
        <div className="border-t border-border px-5 py-3 text-[11px] text-ink-muted space-y-0.5">
          {storePhone && <p className="font-mono font-medium text-ink">{storePhone}</p>}
          {storeAddress && <p className="truncate text-[10px]">{storeAddress}</p>}
        </div>
      )}
    </div>
  );
}

export function Sidebar({ role, mobileOpen, onCloseMobile }: SidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64 lg:border-r lg:border-border print:hidden">
        <SidebarContent role={role} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Menu điều hướng">
          <div
            className="fixed inset-0 bg-ink/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-surface shadow-xl">
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Đóng menu điều hướng"
              className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <SidebarContent role={role} onNavigate={onCloseMobile} />
          </div>
        </div>
      )}
    </>
  );
}
