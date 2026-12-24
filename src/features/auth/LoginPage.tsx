import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Boxes, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { loginSchema, type LoginFormValues } from '@/features/auth/authSchema';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent } from '@/components/ui/Card';

export function LoginPage() {
  const { status, sessionNotice, configIssues, signIn, clearSessionNotice } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isUnconfigured = status === 'unconfigured';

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
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-white shadow-sm">
            <Boxes className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">PlastiStock</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Hệ thống quản lý tồn kho cửa hàng nhựa
          </p>
        </div>

        <Card>
          <CardContent className="space-y-5 p-6">
            <div>
              <h2 className="text-lg font-semibold text-ink">Đăng nhập hệ thống</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Sử dụng tài khoản nội bộ được cấp bởi Chủ cửa hàng.
              </p>
            </div>

            {isUnconfigured && (
              <div
                role="alert"
                className="rounded-lg border border-warning/30 bg-warning-soft/70 p-3.5 text-xs text-warning space-y-1.5"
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

            {sessionNotice && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg border border-warning/30 bg-warning-soft/70 p-3 text-xs font-medium text-warning"
              >
                {sessionNotice}
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger-soft/70 p-3 text-xs font-medium text-danger"
              >
                {submitError}
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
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

            <div className="flex items-start gap-2 rounded-lg bg-surface-muted px-3 py-2.5 text-xs text-ink-muted">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Hai tài khoản được cấp có <strong className="text-ink">quyền nghiệp vụ ngang nhau</strong>; bảo mật và nhật ký kiểm toán được thực thi trực tiếp tại PostgreSQL RLS và RPC.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
