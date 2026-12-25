import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Pencil, Plus, Search } from 'lucide-react';
import { requireSupabase, queryKeys } from '@/lib/api';
import { mapAppError } from '@/lib/errors';
import { useToast } from '@/hooks/useToast';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime } from '@/utils/format';
import type { Database } from '@/types/database.types';

type CategoryRow = Database['public']['Tables']['categories']['Row'];

const categorySchema = z.object({
  code: z.string().trim().min(1, 'Vui lòng nhập mã danh mục').max(32, 'Mã tối đa 32 ký tự'),
  name: z.string().trim().min(1, 'Vui lòng nhập tên danh mục').max(120, 'Tên tối đa 120 ký tự'),
  description: z.string().trim().max(300, 'Mô tả tối đa 300 ký tự').optional(),
});

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .order('code', { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsed = categorySchema.safeParse({ code, name, description });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Dữ liệu danh mục không hợp lệ.');
      }

      const supabase = requireSupabase();
      if (editing) {
        const { error } = await supabase
          .from('categories')
          .update({
            code: parsed.data.code.toUpperCase(),
            name: parsed.data.name,
            description: parsed.data.description || null,
          })
          .eq('id', editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('categories').insert({
          code: parsed.data.code.toUpperCase(),
          name: parsed.data.name,
          description: parsed.data.description || null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
      toast.success(editing ? 'Đã cập nhật danh mục.' : 'Đã thêm danh mục mới.');
      setModalOpen(false);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      setFormError(msg);
      toast.error(msg);
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (row: CategoryRow) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from('categories')
        .update({ is_active: !row.is_active })
        .eq('id', row.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
      toast.success('Đã cập nhật trạng thái danh mục.');
    },
    onError: (err) => toast.error(mapAppError(err).userMessage),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = categoriesQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (item) =>
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        (item.description ?? '').toLowerCase().includes(q),
    );
  }, [categoriesQuery.data, search]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setDescription('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (row: CategoryRow) => {
    setEditing(row);
    setCode(row.code);
    setName(row.name);
    setDescription(row.description ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const columns: Column<CategoryRow>[] = [
    {
      key: 'code',
      header: 'Mã nhóm',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Tên danh mục',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          {r.description && <p className="text-xs text-ink-muted">{r.description}</p>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (r) => (
        <Badge tone={r.is_active ? 'success' : 'neutral'}>
          {r.is_active ? 'Đang dùng' : 'Ngưng dùng'}
        </Badge>
      ),
    },
    {
      key: 'updated',
      header: 'Cập nhật',
      render: (r) => <span className="text-xs text-ink-muted">{formatDateTime(r.updated_at)}</span>,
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
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Danh mục</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Danh mục hàng hóa</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Phân nhóm sản phẩm nhựa gia dụng (hộp nhựa, ly nhựa, túi nilon, rổ thau, chậu...).
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Thêm danh mục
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
              placeholder="Tìm theo mã hoặc tên danh mục..."
              className="h-10 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <p className="font-mono text-xs text-ink-muted">{filtered.length} danh mục</p>
        </div>

        <div className="p-4">
          {categoriesQuery.isLoading ? (
            <LoadingState label="Đang tải danh mục hàng hóa..." />
          ) : categoriesQuery.isError ? (
            <ErrorState
              message={mapAppError(categoriesQuery.error).userMessage}
              onRetry={() => void categoriesQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={filtered}
              rowKey={(r) => r.id}
              emptyTitle="Chưa có danh mục nào"
              emptyDescription="Nhấn 'Thêm danh mục' để tạo nhóm hàng đầu tiên cho cửa hàng."
            />
          )}
        </div>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Chỉnh sửa danh mục' : 'Thêm danh mục mới'}
        description="Mã danh mục nên viết ngắn gọn không dấu (ví dụ: HOP, LY, TUI, RO)."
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
          <Input
            label="Mã danh mục"
            required
            placeholder="Ví dụ: HOP-NHUA"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Input
            label="Tên danh mục"
            required
            placeholder="Ví dụ: Hộp nhựa thực phẩm"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Mô tả"
            placeholder="Ghi chú ngắn (không bắt buộc)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Lưu thay đổi' : 'Tạo danh mục'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
