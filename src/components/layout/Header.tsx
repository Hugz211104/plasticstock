import { LogOut, Menu } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ROLE_LABELS } from '@/types/auth';
import { useAuth } from '@/hooks/useAuth';

interface HeaderProps {
  title: string;
  onOpenMobileMenu: () => void;
}

export function Header({ title, onOpenMobileMenu }: HeaderProps) {
  const { user, profile, signOut } = useAuth();

  const displayName = profile?.full_name || user?.email || 'Tài khoản nội bộ';
  const accountLabel = profile ? ROLE_LABELS[profile.role] : 'Chưa gán vai trò';

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur-xs sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Mở menu điều hướng"
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-border text-ink hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <p className="truncate text-sm font-semibold text-ink sm:text-base">{title}</p>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden text-right sm:block">
          <p className="max-w-44 truncate text-sm font-medium text-ink">{displayName}</p>
          <Badge tone={profile?.is_active ? 'primary' : 'warning'}>{accountLabel}</Badge>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void signOut()}
          aria-label="Đăng xuất khỏi hệ thống"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Đăng xuất</span>
        </Button>
      </div>
    </header>
  );
}
