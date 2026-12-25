import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, ShieldCheck } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type UserRole } from '@/types/auth';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime } from '@/utils/format';
import type { Database } from '@/types/database.types';

type ProfileRow = Database['public']['Tables']['user_profiles']['Row'];
type AuditRow = Database['public']['Tables']['audit_logs']['Row'];

export function UsersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [editing, setEditing] = useState<ProfileRow | null>(null);
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('SALES');
  const [isActive, setIsActive] = useState(true);

  const usersQuery = useQuery({
    queryKey: queryKeys.users,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  const auditQuery = useQuery({
    queryKey: queryKeys.auditLogs,
    enabled: tab === 'audit',
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('id', { ascending: false })
        .limit(150);
      if (error) throw error;
      return data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('admin_update_user_profile', {
        p_user_id: editing.id,
        p_full_name: fullName.trim(),
        p_role: role,
        p_is_active: isActive,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
      void queryClient.invalidateQueries({ queryKey: queryKeys.auditLogs });
      toast.success('Đã cập nhật thông tin & phân quyền nhân sự.');
      setEditing(null);
    },
    onError: (err) => toast.error(mapAppError(err).userMessage),
  });

  const userColumns: Column<ProfileRow>[] = [
    {
      key: 'name',
      header: 'Họ và tên',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">
            {r.full_name} {r.id === user?.id && <span className="text-xs text-primary">(Bạn)</span>}
          </p>
          <p className="font-mono text-[11px] text-ink-muted">{r.id}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Vai trò',
      render: (r) => (
        <Badge tone={r.role === 'ADMIN' ? 'primary' : r.role === 'SALES' ? 'info' : 'warning'}>
          {ROLE_LABELS[r.role]}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (r) => (
        <Badge tone={r.is_active ? 'success' : 'danger'}>
          {r.is_active ? 'Đang hoạt động' : 'Đã khóa'}
        </Badge>
      ),
    },
    {
      key: 'updated',
      header: 'Cập nhật',
      render: (r) => <span className="font-mono text-xs text-ink-muted">{formatDateTime(r.updated_at)}</span>,
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) => (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setEditing(r);
            setFullName(r.full_name);
            setRole(r.role);
            setIsActive(r.is_active);
          }}
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Phân quyền
        </Button>
      ),
    },
  ];

  const userMap = new Map((usersQuery.data ?? []).map((u) => [u.id, u.full_name]));

  const auditColumns: Column<AuditRow>[] = [
    {
      key: 'time',
      header: 'Thời gian',
      render: (r) => <span className="font-mono text-xs text-ink-muted">{formatDateTime(r.created_at)}</span>,
    },
    {
      key: 'actor',
      header: 'Người thực hiện',
      render: (r) => (
        <span className="text-xs font-medium text-ink">
          {r.actor_id ? userMap.get(r.actor_id) ?? r.actor_id.slice(0, 8) : 'Hệ thống'}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Hành động',
      render: (r) => <Badge tone="neutral">{r.action}</Badge>,
    },
    {
      key: 'entity',
      header: 'Đối tượng',
      render: (r) => (
        <span className="font-mono text-xs text-ink-muted">
          {r.entity_type} · {r.entity_id.slice(0, 12)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Quản trị hệ thống</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Nhân sự & Nhật ký kiểm toán</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Phân quyền 3 nhóm tài khoản tại tầng PostgreSQL RLS/RPC và theo dõi lịch sử thao tác bất biến.
        </p>
      </div>

      {/* Role matrix summary */}
      <div className="grid gap-3 md:grid-cols-3">
        {(['ADMIN', 'SALES', 'WAREHOUSE'] as const).map((r) => (
          <Card key={r} padding="sm">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink">{ROLE_LABELS[r]}</p>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{ROLE_DESCRIPTIONS[r]}</p>
          </Card>
        ))}
      </div>

      <div className="flex gap-1 border-b border-border">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`border-b-2 px-4 py-2 text-sm font-medium cursor-pointer ${
            tab === 'users' ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          Danh sách tài khoản ({usersQuery.data?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`border-b-2 px-4 py-2 text-sm font-medium cursor-pointer ${
            tab === 'audit' ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          Nhật ký kiểm toán (150 dòng gần nhất)
        </button>
      </div>

      {tab === 'users' ? (
        <Card padding="sm">
          <div className="mb-3 rounded-md border border-border bg-surface-muted px-3.5 py-2.5 text-xs text-ink-muted">
            Để cấp tài khoản đăng nhập mới, Quản trị viên tạo email/mật khẩu trong <strong>Supabase Auth Dashboard</strong> (hồ sơ nhân sự sẽ được tự động khởi tạo), sau đó gán vai trò tại đây.
          </div>
          {usersQuery.isLoading ? (
            <LoadingState label="Đang tải danh sách tài khoản..." />
          ) : usersQuery.isError ? (
            <ErrorState
              message={mapAppError(usersQuery.error).userMessage}
              onRetry={() => void usersQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={userColumns}
              rows={usersQuery.data ?? []}
              rowKey={(r) => r.id}
              emptyTitle="Chưa có tài khoản nào"
              emptyDescription="Tạo tài khoản trên Supabase Auth để bắt đầu."
            />
          )}
        </Card>
      ) : (
        <Card padding="sm">
          {auditQuery.isLoading ? (
            <LoadingState label="Đang tải nhật ký kiểm toán..." />
          ) : auditQuery.isError ? (
            <ErrorState
              message={mapAppError(auditQuery.error).userMessage}
              onRetry={() => void auditQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={auditColumns}
              rows={auditQuery.data ?? []}
              rowKey={(r) => String(r.id)}
              emptyTitle="Chưa có nhật ký kiểm toán"
              emptyDescription="Mọi thay đổi danh mục, ghi sổ chứng từ, thanh toán và đảo phiếu đều được lưu tự động."
            />
          )}
        </Card>
      )}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Cập nhật tài khoản nhân sự"
        description="Hệ thống chặn tự hạ quyền hoặc tự khóa tài khoản đang đăng nhập."
      >
        {editing && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
          >
            <Input
              label="Họ và tên"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Select
              label="Vai trò phân quyền"
              value={role}
              disabled={editing.id === user?.id}
              onChange={(e) => setRole(e.target.value as UserRole)}
              options={[
                { value: 'ADMIN', label: 'Quản trị viên (ADMIN)' },
                { value: 'SALES', label: 'Nhân viên bán hàng (SALES)' },
                { value: 'WAREHOUSE', label: 'Nhân viên kho (WAREHOUSE)' },
              ]}
            />
            <label className="flex items-center gap-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={isActive}
                disabled={editing.id === user?.id}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-border-strong"
              />
              Cho phép tài khoản hoạt động (bỏ chọn để khóa ngay lập tức)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditing(null)}>
                Hủy
              </Button>
              <Button type="submit" isLoading={updateMutation.isPending}>
                Lưu thay đổi
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
