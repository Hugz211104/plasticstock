import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowUpRight, Boxes, FlaskConical, Lock } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { isDemoEnabled } from '@/lib/env';
import { loginSchema, type LoginFormValues } from '@/features/auth/authSchema';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export function LoginPage() {
  const { status, sessionNotice, configIssues, signIn, clearSessionNotice } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isUnconfigured = status === 'unconfigured';
  const showHostedDemoLanding = isDemoEnabled && isUnconfigured && !import.meta.env.DEV;
  const showDevEnvWarning = isUnconfigured && import.meta.env.DEV;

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
      {/* Editorial left brand column — crisp carbon industrial surface */}
      <aside className="hidden flex-col justify-between border-r border-ink/10 bg-panel-dark p-10 text-ink-inverse lg:col-span-5 lg:flex xl:col-span-6 xl:p-14">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-white/20 bg-white/5 text-white">
            <Boxes className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <span className="text-base font-semibold tracking-tight">PlastiStock</span>
        </div>

        <div className="max-w-lg space-y-6">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-emerald-300/90">
            Sổ kho nhựa chính xác
          </p>
          <h1 className="text-4xl font-semibold leading-[1.12] tracking-tight text-white xl:text-[44px]">
            Quản lý xuất nhập tồn và giá bán theo từng quy cách đóng gói.
          </h1>
          <p className="text-sm leading-relaxed text-white/70">
            Nhập theo thùng, bán lẻ theo thùng, gói hoặc cái với giá bán độc lập. Mọi giao dịch đều lưu snapshot bất biến và nhật ký thao tác theo từng tài khoản.
          </p>

          <dl className="grid grid-cols-3 divide-x divide-white/15 border-y border-white/15 py-5 font-mono">
            <div className="pr-4">
              <dt className="text-[10px] uppercase tracking-wider text-white/50">Quy mô</dt>
              <dd className="mt-1 text-lg font-medium text-white">~50 SKU</dd>
            </div>
            <div className="px-4">
              <dt className="text-[10px] uppercase tracking-wider text-white/50">Mô hình kho</dt>
              <dd className="mt-1 text-lg font-medium text-white">1 kho</dd>
            </div>
            <div className="pl-4">
              <dt className="text-[10px] uppercase tracking-wider text-white/50">Phân quyền</dt>
              <dd className="mt-1 text-lg font-medium text-white">3 vai trò</dd>
            </div>
          </dl>
        </div>

        <div className="flex items-center justify-between border-t border-white/10 pt-5 font-mono text-[11px] text-white/45">
          <span>PlastiStock · Quản lý kho nhựa</span>
          <span>vi-VN · GMT+7</span>
        </div>
      </aside>

      {/* Right operational sign-in column */}
      <main className="flex flex-col items-center justify-center px-6 py-12 lg:col-span-7 xl:col-span-6">
        <div className="w-full max-w-md space-y-8">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-panel-dark text-white">
              <Boxes className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-ink">PlastiStock</p>
              <p className="text-xs text-ink-muted">Hệ thống quản lý kho nhựa</p>
            </div>
          </div>

          <div className="space-y-1.5 border-b border-border pb-5">
            <h2 className="text-2xl font-semibold tracking-tight text-ink">
              {showHostedDemoLanding ? 'Trải nghiệm PlastiStock' : 'Đăng nhập hệ thống'}
            </h2>
            <p className="text-sm text-ink-muted">
              {showHostedDemoLanding
                ? 'Chọn 1 trong 3 vai trò bên dưới để xem thử giao diện và phân quyền thực tế.'
                : 'Sử dụng tài khoản nội bộ được cấp cho cửa hàng.'}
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
                placeholder="nhanvien@plastistock.vn"
                required
                disabled={isUnconfigured}
                error={errors.email?.message}
                {...register('email')}
              />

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
              <p className="text-xs text-ink-muted">
                Dữ liệu mẫu minh họa đầy đủ 50 sản phẩm nhựa, bán hàng POS in hóa đơn 80mm và quản lý kho. Có thể chuyển đổi vai trò bất cứ lúc nào.
              </p>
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
                    <p className="text-[11px] text-ink-muted">Bán hàng POS, in hóa đơn 80mm, xem tồn &amp; giá bán</p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                </Link>
                <Link
                  to="/demo/inventory?role=WAREHOUSE"
                  className="flex items-center justify-between rounded-md border border-border-strong bg-rail px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted"
                >
                  <div>
                    <p className="text-xs font-semibold text-ink">3. Nhân viên kho</p>
                    <p className="text-[11px] text-ink-muted">Nhập thùng, xuất kho, kiểm kê, điều chỉnh quy đổi</p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2.5 border-t border-border pt-5 text-xs text-ink-muted">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Phân quyền chặt chẽ 3 nhóm tài khoản (<strong className="font-semibold text-ink">Admin · Nhân viên bán hàng · Nhân viên kho</strong>), lưu lịch sử thao tác đầy đủ.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
