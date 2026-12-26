import { useState } from 'react';
import { KeyRound, LogOut, Menu } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ROLE_LABELS } from '@/types/auth';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { getSupabaseClient } from '@/lib/supabase';
import { mapAppError } from '@/lib/errors';

interface HeaderProps {
  title: string;
  onOpenMobileMenu: () => void;
}

const passwordSchema = z
  .object({
    newPassword: z.string().min(6, 'Mật khẩu mới cần tối thiểu 6 ký tự.'),
    confirmPassword: z.string().min(6, 'Vui lòng xác nhận mật khẩu mới.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp.',
  });

export function Header({ title, onOpenMobileMenu }: HeaderProps) {
  const { user, profile, signOut } = useAuth();
  const toast = useToast();
  const [pwOpen, setPwOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  const displayName = profile?.full_name || user?.email || 'Tài khoản nội bộ';
  const accountLabel = profile ? ROLE_LABELS[profile.role] : 'Chưa gán vai trò';
  const roleTone =
    !profile?.is_active
      ? 'warning'
      : profile.role === 'ADMIN'
        ? 'primary'
        : profile.role === 'SALES'
          ? 'info'
          : 'warning';

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    const parsed = passwordSchema.safeParse({ newPassword, confirmPassword });
    if (!parsed.success) {
      setPwError(parsed.error.issues[0]?.message ?? 'Mật khẩu không hợp lệ.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setPwError('Chưa cấu hình kết nối Supabase.');
      return;
    }

    setPwSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: parsed.data.newPassword });
      if (error) {
        setPwError(mapAppError(error).userMessage);
        return;
      }
      toast.success('Đã đổi mật khẩu thành công.');
      setNewPassword('');
      setConfirmPassword('');
      setPwOpen(false);
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur-xs sm:px-6 print:hidden">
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

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden text-right sm:block">
            <p className="max-w-44 truncate text-sm font-medium text-ink">{displayName}</p>
            <Badge tone={roleTone}>{accountLabel}</Badge>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setNewPassword('');
              setConfirmPassword('');
              setPwError(null);
              setPwOpen(true);
            }}
            aria-label="Đổi mật khẩu tài khoản"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span className="hidden md:inline">Đổi mật khẩu</span>
          </Button>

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

      <Modal
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        title="Đổi mật khẩu đăng nhập"
        description="Nên dùng tối thiểu 8 ký tự gồm chữ và số để bảo vệ dữ liệu cửa hàng."
        size="sm"
      >
        <form className="space-y-4" onSubmit={(e) => void handlePasswordChange(e)}>
          {pwError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {pwError}
            </div>
          )}
          <Input
            label="Mật khẩu mới"
            type="password"
            required
            autoComplete="new-password"
            placeholder="Tối thiểu 6 ký tự"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <Input
            label="Xác nhận mật khẩu mới"
            type="password"
            required
            autoComplete="new-password"
            placeholder="Nhập lại mật khẩu mới"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPwOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={pwSaving}>
              Cập nhật mật khẩu
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
