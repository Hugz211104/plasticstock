import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ArrowLeft, CheckCircle2, Copy, Eye, EyeOff, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
import { useToast } from '@/hooks/useToast';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { BRAND } from '@/lib/branding';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type UserRole } from '@/types/auth';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';

const createStaffSchema = z.object({
  full_name: z.string().trim().min(2, 'Họ tên nhân viên cần ít nhất 2 ký tự.').max(100, 'Họ tên tối đa 100 ký tự.'),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[^0-9]/g, ''))
    .refine((v) => /^[0-9]{9,11}$/.test(v), 'Số điện thoại phải gồm 9 đến 11 chữ số.'),
  cccd: z
    .string()
    .trim()
    .transform((v) => v.replace(/[^0-9]/g, ''))
    .refine((v) => /^[0-9]{12}$/.test(v), 'Số CCCD phải gồm đúng 12 chữ số.'),
  email: z.email({ error: 'Vui lòng nhập địa chỉ email hợp lệ.' }),
  password: z.string().min(6, 'Mật khẩu khởi tạo tối thiểu 6 ký tự.').max(72, 'Mật khẩu tối đa 72 ký tự.'),
  role: z.enum(['ADMIN', 'SALES', 'WAREHOUSE']),
  captcha_code: z.string().trim().min(6, 'Vui lòng nhập đủ 6 ký tự mã xác nhận CAPTCHA.'),
});

interface CreatedStaffResult {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  cccd: string;
  role: UserRole;
  password: string;
}

interface CaptchaState {
  svgDataUrl: string;
  token: string;
}

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = 'SN';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  for (const b of bytes) {
    result += chars[b % chars.length];
  }
  return result;
}

export function CreateUserPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [cccd, setCccd] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<UserRole>('SALES');
  const [captchaCode, setCaptchaCode] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [createdStaff, setCreatedStaff] = useState<CreatedStaffResult | null>(null);

  const captchaQuery = useQuery<CaptchaState>({
    queryKey: ['admin-create-user-captcha'],
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: { action: 'captcha' },
      });
      if (error || !data || typeof data !== 'object' || !('svg' in data) || !('token' in data)) {
        throw new Error('Không thể tải mã CAPTCHA.');
      }
      const { svg, token } = data as { svg: string; token: string };
      return {
        svgDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
        token,
      };
    },
  });

  const captcha = captchaQuery.data ?? null;
  const captchaLoading = captchaQuery.isFetching;

  const refreshCaptcha = () => {
    setCaptchaCode('');
    void captchaQuery.refetch();
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!captcha?.token) {
        throw new Error('Mã CAPTCHA chưa sẵn sàng. Vui lòng bấm tải lại mã.');
      }

      const parsed = createStaffSchema.safeParse({
        full_name: fullName,
        phone,
        cccd,
        email: email.trim().toLowerCase(),
        password,
        role,
        captcha_code: captchaCode,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Thông tin tài khoản không hợp lệ.');
      }

      const supabase = requireSupabase();
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: {
          ...parsed.data,
          captcha_token: captcha.token,
        },
      });

      if (error) {
        let message = 'Không thể tạo tài khoản nhân viên. Vui lòng thử lại.';
        if ('context' in error && error.context instanceof Response) {
          const payload = (await error.context.json().catch(() => null)) as { error?: string } | null;
          if (payload?.error) message = payload.error;
        }
        throw new Error(message);
      }

      const payload = data as {
        id?: string;
        email?: string;
        full_name?: string;
        phone?: string;
        cccd?: string;
        role?: UserRole;
        error?: string;
      } | null;

      if (!payload || payload.error || !payload.id) {
        throw new Error(payload?.error ?? 'Phản hồi tạo tài khoản không hợp lệ.');
      }

      return {
        id: payload.id,
        email: payload.email ?? parsed.data.email,
        full_name: payload.full_name ?? parsed.data.full_name,
        phone: payload.phone ?? parsed.data.phone,
        cccd: payload.cccd ?? parsed.data.cccd,
        role: payload.role ?? parsed.data.role,
        password: parsed.data.password,
      } satisfies CreatedStaffResult;
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
      void queryClient.invalidateQueries({ queryKey: queryKeys.auditLogs });
      setCreatedStaff(result);
      setFullName('');
      setPhone('');
      setCccd('');
      setEmail('');
      setPassword('');
      setRole('SALES');
      refreshCaptcha();
      toast.success(`Đã tạo tài khoản cho ${result.full_name}.`);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Không thể tạo tài khoản nhân viên.';
      setFormError(msg);
      toast.error(msg);
      refreshCaptcha();
    },
  });

  const { storeName } = useStoreSettings();
  const copyCredentials = async () => {
    if (!createdStaff) return;
    const text = [
      `Thông tin đăng nhập hệ thống ${storeName}:`,
      `- Đường dẫn: ${window.location.origin}/login`,
      `- Họ tên: ${createdStaff.full_name}`,
      `- SĐT: ${createdStaff.phone}`,
      `- CCCD: ${createdStaff.cccd}`,
      `- Vai trò: ${ROLE_LABELS[createdStaff.role]}`,
      `- Email: ${createdStaff.email}`,
      `- Mật khẩu khởi tạo: ${createdStaff.password}`,
      '(Vui lòng đăng nhập và bấm "Đổi mật khẩu" ở góc trên bên phải.)',
    ].join('\n');
    await navigator.clipboard.writeText(text);
    toast.success('Đã sao chép thông tin đăng nhập để gửi nhân viên.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to="/users"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Quay về Nhân sự &amp; Kiểm toán
          </Link>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink">
            Tạo tài khoản nhân viên mới
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Cấp tài khoản nội bộ trực tiếp cho nhân sự {storeName} — lưu đầy đủ SĐT, CCCD và xác thực CAPTCHA phía máy chủ.
          </p>
        </div>
      </div>

      {createdStaff && (
        <Card padding="md" className="border-primary/40 bg-primary-soft/50">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-primary">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <h2 className="text-sm font-semibold">Đã tạo tài khoản thành công!</h2>
              </div>
              <div className="space-y-1 text-xs text-ink">
                <p>
                  Họ tên: <strong>{createdStaff.full_name}</strong> ·{' '}
                  <Badge tone="primary">{ROLE_LABELS[createdStaff.role]}</Badge>
                </p>
                <p className="font-mono">
                  SĐT: {createdStaff.phone} · CCCD: {createdStaff.cccd}
                </p>
                <p className="font-mono">Email: {createdStaff.email}</p>
                <p className="font-mono">Mật khẩu khởi tạo: {createdStaff.password}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void copyCredentials()}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Sao chép gửi nhân viên
              </Button>
              <Link to="/users">
                <Button size="sm" variant="outline">
                  Xem danh sách nhân sự
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <Card padding="md" className="lg:col-span-7">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              createMutation.mutate();
            }}
          >
            {formError && (
              <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger">
                {formError}
              </div>
            )}

            <Input
              label="Họ và tên nhân viên"
              required
              placeholder="Ví dụ: Nguyễn Văn Minh"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Số điện thoại"
                type="tel"
                inputMode="numeric"
                required
                placeholder="0901234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^0-9\s.-]/g, ''))}
              />
              <Input
                label="Số CCCD (12 chữ số)"
                inputMode="numeric"
                maxLength={12}
                required
                placeholder="056098001234"
                value={cccd}
                onChange={(e) => setCccd(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))}
              />
            </div>

            <Input
              label="Email đăng nhập"
              type="email"
              required
              placeholder={BRAND.emailPlaceholder}
              hint="Dùng làm tên đăng nhập. Hệ thống tự kích hoạt ngay không cần xác minh email."
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <div className="space-y-1.5">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Mật khẩu khởi tạo"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Tối thiểu 6 ký tự"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-11"
                  onClick={() => {
                    setPassword(generateStrongPassword());
                    setShowPassword(true);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Tạo tự động
                </Button>
              </div>
            </div>

            <Select
              label="Vai trò phân quyền"
              required
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              options={[
                { value: 'SALES', label: 'Nhân viên bán hàng (SALES)' },
                { value: 'WAREHOUSE', label: 'Nhân viên kho (WAREHOUSE)' },
                { value: 'ADMIN', label: 'Quản trị viên (ADMIN)' },
              ]}
            />

            {/* Server-signed SVG CAPTCHA */}
            <div className="space-y-2 rounded-md border border-border bg-surface-muted/70 p-3.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Mã xác nhận (CAPTCHA) <span className="text-danger">*</span>
              </label>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex h-[46px] w-[184px] items-center justify-center overflow-hidden rounded-md border border-border-strong bg-white">
                  {captcha ? (
                    <img
                      src={captcha.svgDataUrl}
                      alt="Mã xác nhận CAPTCHA"
                      width={184}
                      height={46}
                      className="select-none"
                    />
                  ) : (
                    <span className="text-xs text-ink-muted">
                      {captchaLoading ? 'Đang tải...' : 'Chưa có mã'}
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={captchaLoading}
                  onClick={refreshCaptcha}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${captchaLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Đổi mã
                </Button>
                <input
                  type="text"
                  required
                  maxLength={6}
                  autoComplete="off"
                  placeholder="Nhập 6 ký tự"
                  aria-label="Nhập mã xác nhận CAPTCHA"
                  value={captchaCode}
                  onChange={(e) => setCaptchaCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                  className="h-11 w-36 rounded-md border border-border-strong bg-surface px-3 font-mono text-sm font-semibold tracking-widest text-ink uppercase focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <p className="text-[11px] text-ink-muted">
                Mã xác nhận có hiệu lực 5 phút và được kiểm tra trực tiếp trên máy chủ trước khi tạo tài khoản.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Link to="/users">
                <Button variant="outline">Hủy</Button>
              </Link>
              <Button type="submit" isLoading={createMutation.isPending} disabled={!captcha}>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Tạo tài khoản nhân viên
              </Button>
            </div>
          </form>
        </Card>

        <div className="space-y-3 lg:col-span-5">
          <Card padding="md" className="space-y-3">
            <div className="flex items-center gap-2 text-primary">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">Phân quyền chuẩn 3 vai trò</h2>
            </div>
            <div className="space-y-3 text-xs">
              {(['ADMIN', 'SALES', 'WAREHOUSE'] as const).map((r) => (
                <div key={r} className="rounded-md border border-border bg-surface-muted p-3">
                  <p className="font-semibold text-ink">{ROLE_LABELS[r]}</p>
                  <p className="mt-1 text-ink-muted leading-relaxed">{ROLE_DESCRIPTIONS[r]}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
