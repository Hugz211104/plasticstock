import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowUpRight, FlaskConical, Lock, MapPin, Phone } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { isDemoEnabled } from '@/lib/env';
import { BRAND } from '@/lib/branding';
import { getSupabaseClient } from '@/lib/supabase';
import {
  forgotPasswordSchema,
  loginSchema,
  type LoginFormValues,
} from '@/features/auth/authSchema';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

const PRODUCT_TAGS = ['Tồn kho WAC', 'Bán sỉ & lẻ POS', 'Công nợ', 'Sổ quỹ & chốt ca', 'VietQR động'];

export function LoginPage() {
  const { status, sessionNotice, configIssues, signIn, clearSessionNotice } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);

  const isUnconfigured = status === 'unconfigured';
  const showHostedDemoLanding = isDemoEnabled && isUnconfigured && !import.meta.env.DEV;
  const showDevEnvWarning = isUnconfigured && import.meta.env.DEV;

  const handleForgotSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setForgotError(null);
    const parsed = forgotPasswordSchema.safeParse({ email: forgotEmail });
    if (!parsed.success) {
      setForgotError(parsed.error.issues[0]?.message ?? 'Email không hợp lệ.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setForgotError('Chưa cấu hình kết nối Supabase.');
      return;
    }

    setForgotSubmitting(true);
    try {
      await supabase.auth.resetPasswordForEmail(parsed.data.email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      // Always display neutral feedback to avoid leaking registered emails.
      setForgotSent(true);
    } catch {
      setForgotSent(true);
    } finally {
      setForgotSubmitting(false);
    }
  };

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitError(null);
    clearSessionNotice();
    const result = await signIn(values.email, values.password);
    if (!result.ok) {
      setSubmitError(result.message);
    }
  };

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-12">
      {/* Left brand panel */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-primary/20 bg-panel-dark p-10 text-ink-inverse lg:col-span-5 lg:flex xl:col-span-6 xl:p-14">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-brand-red via-brand-gold to-primary" />

        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border-2 border-brand-gold/80 bg-brand-red font-bold tracking-tight text-white shadow-sm">
            {BRAND.shortCode}
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight text-white">{BRAND.name}</p>
            <p className="font-mono text-[11px] uppercase tracking-wider text-emerald-200/80">
              {BRAND.tagline}
            </p>
          </div>
        </div>

        <div className="max-w-lg space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-white/5 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-emerald-200">
            Hệ thống quản lý kho &amp; bán hàng nội bộ
          </div>

          <h1 className="text-3xl font-bold leading-[1.15] tracking-tight text-white xl:text-4xl">
            {BRAND.headline}
          </h1>

          <div className="flex flex-wrap gap-2">
            {PRODUCT_TAGS.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-white/15 bg-white/8 px-2.5 py-1 text-xs font-medium text-emerald-50"
              >
                {tag}
              </span>
            ))}
          </div>

          <dl className="grid grid-cols-3 divide-x divide-white/15 border-y border-white/15 py-4 font-mono">
            <div className="pr-4">
              <dt className="text-[10px] uppercase tracking-wider text-emerald-200/70">Phân quyền</dt>
              <dd className="mt-1 text-base font-semibold text-white">3 Vai trò</dd>
            </div>
            <div className="px-4">
              <dt className="text-[10px] uppercase tracking-wider text-emerald-200/70">Mô hình</dt>
              <dd className="mt-1 text-base font-semibold text-white">1 Kho · POS</dd>
            </div>
            <div className="pl-4">
              <dt className="text-[10px] uppercase tracking-wider text-emerald-200/70">Hóa đơn</dt>
              <dd className="mt-1 text-base font-semibold text-white">In nhiệt 80mm</dd>
            </div>
          </dl>

          {(BRAND.address || BRAND.phone) && (
            <div className="space-y-2 text-xs text-emerald-100/85">
              {BRAND.address && (
                <p className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-gold" aria-hidden="true" />
                  <span>{BRAND.address}</span>
                </p>
              )}
              {BRAND.phone && (
                <p className="flex items-center gap-2 font-mono">
                  <Phone className="h-4 w-4 shrink-0 text-brand-gold" aria-hidden="true" />
                  <span>{BRAND.phone}</span>
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/15 pt-5 font-mono text-[11px] text-emerald-200/60">
          <span>{BRAND.name} · Admin · Bán hàng · Kho</span>
          <span>vi-VN · GMT+7</span>
        </div>
      </aside>

      {/* Right operational sign-in column */}
      <main className="flex flex-col items-center justify-center px-6 py-12 lg:col-span-7 xl:col-span-6">
        <div className="w-full max-w-md space-y-7">
          <div className="flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-brand-gold bg-brand-red text-sm font-bold text-white">
              {BRAND.shortCode}
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-ink">{BRAND.name}</p>
              <p className="text-xs text-ink-muted">{BRAND.tagline}</p>
            </div>
          </div>

          <div className="space-y-1.5 border-b border-border pb-5">
            <h2 className="text-2xl font-bold tracking-tight text-ink">
              {showHostedDemoLanding ? `Trải nghiệm ${BRAND.name}` : 'Đăng nhập hệ thống'}
            </h2>
            <p className="text-sm text-ink-muted">
              {showHostedDemoLanding
                ? 'Chọn 1 trong 3 vai trò bên dưới để xem thử giao diện và phân quyền thực tế.'
                : 'Đăng nhập bằng tài khoản nội bộ (Quản trị · Bán hàng · Kho).'}
            </p>
          </div>

          {showDevEnvWarning && (
            <div
              role="alert"
              className="rounded-md border border-warning/40 bg-warning-soft/80 p-4 text-xs text-warning space-y-1.5"
            >
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                Chưa cấu hình kết nối Supabase
              </p>
              <p>
                Tạo tệp <code className="font-mono font-semibold">.env.local</code> từ{' '}
                <code className="font-mono font-semibold">.env.example</code> và khởi động lại Vite:
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                {configIssues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          {!showHostedDemoLanding && sessionNotice && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-md border border-warning/40 bg-warning-soft/80 p-3.5 text-xs font-medium text-warning"
            >
              {sessionNotice}
            </div>
          )}

          {!showHostedDemoLanding && submitError && (
            <div
              role="alert"
              className="rounded-md border border-danger/35 bg-danger-soft/80 p-3.5 text-xs font-medium text-danger"
            >
              {submitError}
            </div>
          )}

          {!showHostedDemoLanding && (
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
              <Input
                label="Email"
                type="email"
                autoComplete="email"
                placeholder={BRAND.emailPlaceholder}
                required
                disabled={isUnconfigured}
                error={errors.email?.message}
                {...register('email')}
              />

              <div className="space-y-1.5">
                <Input
                  label="Mật khẩu"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  required
                  disabled={isUnconfigured}
                  error={errors.password?.message}
                  {...register('password')}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isUnconfigured}
                    onClick={() => {
                      setForgotError(null);
                      setForgotSent(false);
                      setForgotOpen(true);
                    }}
                    className="text-xs font-medium text-primary hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    Quên mật khẩu?
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                isLoading={isSubmitting}
                disabled={isUnconfigured}
              >
                {isSubmitting ? 'Đang xác thực...' : 'Đăng nhập'}
              </Button>
            </form>
          )}

          {isDemoEnabled && (
            <div className="rounded-md border border-border bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                  <FlaskConical className="h-4 w-4 text-primary" aria-hidden="true" />
                  Bản xem thử theo 3 loại tài khoản
                </div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-primary">50 SKU mẫu</span>
              </div>
              <div className="grid gap-2">
                <Link
                  to="/demo?role=ADMIN"
                  className="flex items-center justify-between rounded-md border border-primary/40 bg-primary-soft/60 px-3.5 py-2.5 text-left transition-colors hover:bg-primary-soft"
                >
                  <div>
                    <p className="text-xs font-semibold text-primary">1. Quản trị viên (Admin)</p>
                    <p className="text-[11px] text-ink-muted">Toàn quyền: POS, Kho, Giá bán, Báo cáo lãi lỗ</p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                </Link>
                <Link
                  to="/demo/pos?role=SALES"
                  className="flex items-center justify-between rounded-md border border-border-strong bg-rail px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted"
                >
                  <div>
                    <p className="text-xs font-semibold text-ink">2. Nhân viên bán hàng</p>
                    <p className="text-[11px] text-ink-muted">Bán hàng POS, in hóa đơn 80mm, thu công nợ</p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                </Link>
                <Link
                  to="/demo/inventory?role=WAREHOUSE"
                  className="flex items-center justify-between rounded-md border border-border-strong bg-rail px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted"
                >
                  <div>
                    <p className="text-xs font-semibold text-ink">3. Nhân viên kho</p>
                    <p className="text-[11px] text-ink-muted">Nhập thùng, xuất kho, kiểm kê, điều chỉnh tồn</p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2.5 border-t border-border pt-5 text-xs text-ink-muted">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Hệ thống nội bộ <strong className="font-semibold text-ink">{BRAND.name}</strong> — phân quyền riêng cho Quản trị viên, Nhân viên bán hàng và Nhân viên kho.
            </span>
          </div>
        </div>
      </main>

      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Khôi phục mật khẩu"
        description="Nhập email tài khoản để nhận liên kết đặt lại mật khẩu qua hộp thư."
      >
        {forgotSent ? (
          <div className="space-y-4">
            <div
              role="status"
              className="rounded-md border border-primary/30 bg-primary-soft/60 p-3.5 text-xs leading-relaxed text-ink"
            >
              Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi. Vui lòng
              kiểm tra hộp thư (kể cả thư rác).
            </div>
            <div className="flex justify-end">
              <Button type="button" onClick={() => setForgotOpen(false)}>
                Đóng
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleForgotSubmit} noValidate className="space-y-4">
            <Input
              label="Email tài khoản"
              type="email"
              autoComplete="email"
              required
              placeholder={BRAND.emailPlaceholder}
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              error={forgotError ?? undefined}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setForgotOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" isLoading={forgotSubmitting}>
                Gửi liên kết khôi phục
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
