import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Pencil, Plus, Search } from 'lucide-react';
import { requireSupabase, queryKeys } from '@/lib/api';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import type { Database } from '@/types/database.types';

type SupplierRow = Database['public']['Tables']['suppliers']['Row'];

const supplierSchema = z.object({
  code: z.string().trim().min(1, 'Vui lòng nhập mã nhà cung cấp').max(32),
  name: z.string().trim().min(1, 'Vui lòng nhập tên nhà cung cấp').max(150),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(250).optional(),
  note: z.string().trim().max(300).optional(),
});

export function SuppliersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierRow | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const suppliersQuery = useQuery({
    queryKey: queryKeys.suppliers,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('suppliers')
        .select('*')
        .order('code', { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsed = supplierSchema.safeParse({ code, name, phone, address, note });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Dữ liệu nhà cung cấp không hợp lệ.');
      }

      const supabase = requireSupabase();
      const payload = {
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        phone: parsed.data.phone || null,
        address: parsed.data.address || null,
        note: parsed.data.note || null,
      };

      if (editing) {
        const { error } = await supabase.from('suppliers').update(payload).eq('id', editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('suppliers').insert({
          ...payload,
          created_by: user?.id ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      toast.success(editing ? 'Đã cập nhật nhà cung cấp.' : 'Đã thêm nhà cung cấp mới.');
      setModalOpen(false);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      setFormError(msg);
      toast.error(msg);
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (row: SupplierRow) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from('suppliers')
        .update({ is_active: !row.is_active })
        .eq('id', row.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      toast.success('Đã cập nhật trạng thái nhà cung cấp.');
    },
    onError: (err) => toast.error(mapAppError(err).userMessage),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = suppliersQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        (s.phone ?? '').toLowerCase().includes(q),
    );
  }, [suppliersQuery.data, search]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setPhone('');
    setAddress('');
    setNote('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (row: SupplierRow) => {
    setEditing(row);
    setCode(row.code);
    setName(row.name);
    setPhone(row.phone ?? '');
    setAddress(row.address ?? '');
    setNote(row.note ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const columns: Column<SupplierRow>[] = [
    {
      key: 'code',
      header: 'Mã NCC',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Tên nhà cung cấp',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          {r.address && <p className="text-xs text-ink-muted">{r.address}</p>}
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Điện thoại',
      render: (r) => <span className="font-mono text-xs text-ink">{r.phone ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (r) => (
        <Badge tone={r.is_active ? 'success' : 'neutral'}>
          {r.is_active ? 'Đang hợp tác' : 'Ngưng dùng'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="outline" onClick={() => openEdit(r)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Sửa
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={toggleMutation.isPending}
            onClick={() => toggleMutation.mutate(r)}
          >
            {r.is_active ? 'Ẩn' : 'Bật lại'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Đối tác</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Nhà cung cấp</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Quản lý xưởng nhựa, đại lý sỉ và nguồn nhập hàng cho kho.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Thêm nhà cung cấp
        </Button>
      </div>

      <Card padding="none">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative max-w-sm flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã, tên hoặc số điện thoại..."
              className="h-10 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <p className="font-mono text-xs text-ink-muted">{filtered.length} nhà cung cấp</p>
        </div>
        <div className="p-4">
          {suppliersQuery.isLoading ? (
            <LoadingState label="Đang tải danh sách nhà cung cấp..." />
          ) : suppliersQuery.isError ? (
            <ErrorState
              message={mapAppError(suppliersQuery.error).userMessage}
              onRetry={() => void suppliersQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={filtered}
              rowKey={(r) => r.id}
              emptyTitle="Chưa có nhà cung cấp nào"
              emptyDescription="Thêm nhà cung cấp để ghi nhận phiếu nhập hàng và công nợ phải trả."
            />
          )}
        </div>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Chỉnh sửa nhà cung cấp' : 'Thêm nhà cung cấp mới'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setFormError(null);
            saveMutation.mutate();
          }}
        >
          {formError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {formError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Mã NCC" required placeholder="NCC-01" value={code} onChange={(e) => setCode(e.target.value)} />
            <Input label="Số điện thoại" placeholder="090x xxx xxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <Input label="Tên nhà cung cấp" required placeholder="Công ty Nhựa Duy Tân..." value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Địa chỉ" placeholder="Số nhà, quận/huyện, tỉnh/TP" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Input label="Ghi chú" placeholder="Điều khoản giao hàng, công nợ..." value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Lưu thay đổi' : 'Thêm nhà cung cấp'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
