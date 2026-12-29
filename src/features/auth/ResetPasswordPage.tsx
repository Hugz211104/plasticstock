import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase';
import { mapAppError } from '@/lib/errors';
import { BRAND } from '@/lib/branding';
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from '@/features/auth/authSchema';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setReady(true);
      return;
    }

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
        setHasSession(true);
        setReady(true);
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) {
        setHasSession(true);
      }
      setReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      password: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (values: ResetPasswordFormValues) => {
    setSubmitError(null);
    const supabase = getSupabaseClient();
    if (!supabase) {
      setSubmitError('Chưa cấu hình kết nối Supabase.');
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: values.password });
    if (error) {
      setSubmitError(mapAppError(error).userMessage);
      return;
    }

    await supabase.auth.signOut().catch(() => undefined);
    setDone(true);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md space-y-6 rounded-lg border border-border bg-surface p-7 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-brand-gold/80 bg-brand-red text-sm font-bold text-white">
            {BRAND.shortCode}
          </div>
          <div>
            <p className="text-base font-bold tracking-tight text-ink">{BRAND.name}</p>
            <p className="text-xs text-ink-muted">Đặt lại mật khẩu đăng nhập</p>
          </div>
        </div>

        {done ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-md border border-primary/30 bg-primary-soft/60 p-3.5 text-xs text-ink">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>Đã cập nhật mật khẩu mới thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.</span>
            </div>
            <Button className="w-full" onClick={() => navigate('/login', { replace: true })}>
              Quay về trang đăng nhập
            </Button>
          </div>
        ) : !ready ? (
          <p className="text-sm text-ink-muted">Đang xác thực liên kết khôi phục...</p>
        ) : !hasSession ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-md border border-warning/40 bg-warning-soft/80 p-3.5 text-xs text-warning"
            >
              Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu liên kết mới tại trang đăng nhập.
            </div>
            <Link to="/login" className="block">
              <Button variant="outline" className="w-full">
                Quay về trang đăng nhập
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
              Nhập mật khẩu mới cho tài khoản
            </div>

            {submitError && (
              <div
                role="alert"
                className="rounded-md border border-danger/35 bg-danger-soft/80 p-3 text-xs font-medium text-danger"
              >
                {submitError}
              </div>
            )}

            <Input
              label="Mật khẩu mới"
              type="password"
              autoComplete="new-password"
              placeholder="Tối thiểu 6 ký tự"
              required
              error={errors.password?.message}
              {...register('password')}
            />

            <Input
              label="Xác nhận mật khẩu mới"
              type="password"
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu mới"
              required
              error={errors.confirmPassword?.message}
              {...register('confirmPassword')}
            />

            <Button type="submit" size="lg" className="w-full" isLoading={isSubmitting}>
              {isSubmitting ? 'Đang cập nhật...' : 'Lưu mật khẩu mới'}
            </Button>

            <div className="text-center">
              <Link to="/login" className="text-xs font-medium text-ink-muted hover:text-primary hover:underline">
                Hủy và quay về đăng nhập
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
