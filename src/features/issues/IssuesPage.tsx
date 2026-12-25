import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { createAndPostStockDocument, queryKeys, requireSupabase } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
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
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';
import type { Database } from '@/types/database.types';

type DocRow = Database['public']['Tables']['stock_documents']['Row'];
type DocItemRow = Database['public']['Tables']['stock_document_items']['Row'];

interface IssueDraftLine {
  key: string;
  sku_id: string;
  unit_id: string;
  quantity: string;
}

const STATUS_BADGE: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  draft: { label: 'Nháp', tone: 'neutral' },
  posted: { label: 'Đã ghi sổ', tone: 'success' },
  reversed: { label: 'Đã đảo', tone: 'danger' },
  cancelled: { label: 'Đã hủy', tone: 'warning' },
};

export function IssuesPage() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const canCreateIssue = profile?.role === 'ADMIN' || profile?.role === 'WAREHOUSE';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [createOpen, setCreateOpen] = useState(false);
  const [detailDoc, setDetailDoc] = useState<DocRow | null>(null);
  const [reverseDoc, setReverseDoc] = useState<DocRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<IssueDraftLine[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const issuesQuery = useQuery({
    queryKey: queryKeys.documents('issue'),
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('stock_documents')
        .select('*')
        .eq('doc_type', 'issue')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

  const skusQuery = useQuery({
    queryKey: ['issue-skus'],
    enabled: createOpen,
    queryFn: async () => {
      const supabase = requireSupabase();
      const [skusRes, unitsRes, balRes] = await Promise.all([
        supabase.from('product_skus').select('id, sku_code, name, base_unit_id').eq('is_active', true).order('sku_code'),
        supabase.from('units').select('id, name'),
        supabase.from('inventory_balances').select('sku_id, quantity_on_hand'),
      ]);
      if (skusRes.error) throw skusRes.error;
      if (unitsRes.error) throw unitsRes.error;
      if (balRes.error) throw balRes.error;
      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));
      const balMap = new Map(balRes.data.map((b) => [b.sku_id, Number(b.quantity_on_hand)]));
      return skusRes.data.map((s) => ({
        ...s,
        unit_name: unitMap.get(s.base_unit_id) ?? '—',
        stock: balMap.get(s.id) ?? 0,
      }));
    },
  });

  const detailItemsQuery = useQuery({
    queryKey: queryKeys.documentItems(detailDoc?.id ?? ''),
    enabled: Boolean(detailDoc),
    queryFn: async () => {
      if (!detailDoc) return [] as DocItemRow[];
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('stock_document_items')
        .select('*')
        .eq('document_id', detailDoc.id);
      if (error) throw error;
      return data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('Phiên đăng nhập không hợp lệ.');
      if (lines.length === 0) throw new Error('Vui lòng thêm ít nhất 1 dòng hàng xuất.');
      const parsedLines = lines.map((l) => {
        const qty = Number(l.quantity);
        if (!l.sku_id || !l.unit_id) throw new Error('Vui lòng chọn mã hàng cần xuất.');
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('Số lượng xuất phải lớn hơn 0.');
        return { sku_id: l.sku_id, unit_id: l.unit_id, entered_quantity: qty };
      });

      return createAndPostStockDocument({
        doc_type: 'issue',
        reason: reason.trim() || 'Xuất kho nội bộ',
        note: reason.trim() || null,
        created_by: user.id,
        lines: parsedLines,
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents('issue') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryLedger });
      toast.success(`Đã ghi sổ phiếu xuất ${res.doc_number}.`);
      setCreateOpen(false);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      setFormError(msg);
      toast.error(msg);
    },
  });

  const reverseMutation = useMutation({
    mutationFn: async () => {
      if (!reverseDoc) return;
      if (reverseReason.trim().length < 3) throw new Error('Vui lòng nhập lý do đảo phiếu.');
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('reverse_stock_document', {
        p_document_id: reverseDoc.id,
        p_idempotency_key: createIdempotencyKey(),
        p_reason: reverseReason.trim(),
        p_refund_payments: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents('issue') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryLedger });
      toast.success('Đã đảo phiếu xuất và hoàn tác tồn kho.');
      setReverseDoc(null);
      setReverseReason('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const openCreateModal = () => {
    setReason('');
    setLines([{ key: String(Date.now()), sku_id: '', unit_id: '', quantity: '1' }]);
    setFormError(null);
    setCreateOpen(true);
  };

  const columns: Column<DocRow>[] = [
    {
      key: 'doc_number',
      header: 'Số phiếu',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.doc_number}</span>,
    },
    {
      key: 'reason',
      header: 'Lý do / Ghi chú',
      render: (r) => <span className="text-sm text-ink">{r.reason ?? r.note ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (r) => {
        const meta = STATUS_BADGE[r.status] ?? { label: r.status, tone: 'neutral' as const };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      key: 'time',
      header: 'Ngày tạo',
      render: (r) => <span className="font-mono text-xs text-ink-muted">{formatDateTime(r.created_at)}</span>,
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setDetailDoc(r)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Xem
          </Button>
          {isAdmin && r.status === 'posted' && (
            <Button size="sm" variant="ghost" onClick={() => setReverseDoc(r)}>
              <RotateCcw className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
              Đảo phiếu
            </Button>
          )}
        </div>
      ),
    },
  ];

  const skus = skusQuery.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Nghiệp vụ kho</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Phiếu xuất kho</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Xuất kho nội bộ, xuất hủy hàng vỡ/hỏng hoặc mẫu thử — tự động trừ tồn kho và chống xuất âm.
          </p>
        </div>
        {canCreateIssue && (
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tạo phiếu xuất
          </Button>
        )}
      </div>

      <Card padding="sm">
        {issuesQuery.isLoading ? (
          <LoadingState label="Đang tải danh sách phiếu xuất..." />
        ) : issuesQuery.isError ? (
          <ErrorState
            message={mapAppError(issuesQuery.error).userMessage}
            onRetry={() => void issuesQuery.refetch()}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={issuesQuery.data ?? []}
            rowKey={(r) => r.id}
            emptyTitle="Chưa có phiếu xuất kho nào"
            emptyDescription="Phiếu xuất dùng cho xuất nội bộ/hư hỏng (bán hàng khách lẻ thực hiện ở màn hình POS)."
          />
        )}
      </Card>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo & Ghi sổ phiếu xuất kho"
        size="lg"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setFormError(null);
            createMutation.mutate();
          }}
        >
          {formError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {formError}
            </div>
          )}
          <Input
            label="Lý do xuất kho"
            required
            placeholder="Xuất hủy hàng vỡ, xuất dùng nội bộ cửa hàng..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Hàng hóa cần xuất</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setLines((prev) => [...prev, { key: `${Date.now()}-${prev.length}`, sku_id: '', unit_id: '', quantity: '1' }])}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Thêm dòng
              </Button>
            </div>
            {lines.map((line) => (
              <div key={line.key} className="grid gap-2 rounded-md border border-border bg-surface-muted p-3 sm:grid-cols-12">
                <div className="sm:col-span-8">
                  <select
                    aria-label="Chọn sản phẩm"
                    value={line.sku_id}
                    onChange={(e) => {
                      const next = skus.find((s) => s.id === e.target.value);
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, sku_id: e.target.value, unit_id: next?.base_unit_id ?? '' }
                            : l,
                        ),
                      );
                    }}
                    className="h-10 w-full rounded-md border border-border-strong bg-surface px-2.5 text-xs text-ink"
                  >
                    <option value="">-- Chọn SKU (ĐV cơ bản) --</option>
                    {skus.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.sku_code} — {s.name} (Tồn: {formatQty(s.stock)} {s.unit_name})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <input
                    aria-label="Số lượng xuất"
                    type="number"
                    step="any"
                    min={0.001}
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, quantity: e.target.value } : l)))
                    }
                    className="h-10 w-full rounded-md border border-border-strong bg-surface px-2.5 font-mono text-xs text-ink"
                  />
                </div>
                <div className="flex items-center justify-end sm:col-span-1">
                  <button
                    type="button"
                    aria-label="Xóa dòng"
                    disabled={lines.length <= 1}
                    onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                    className="rounded p-2 text-ink-muted hover:bg-danger-soft hover:text-danger disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Ghi sổ phiếu xuất
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc ? `Chi tiết phiếu xuất ${detailDoc.doc_number}` : 'Chi tiết phiếu'}
        size="lg"
      >
        {detailItemsQuery.isLoading ? (
          <LoadingState label="Đang tải dòng hàng..." />
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface-muted text-ink-muted">
                <tr>
                  <th className="px-3 py-2">Sản phẩm</th>
                  <th className="px-3 py-2 text-right">SL xuất</th>
                  <th className="px-3 py-2 text-right">Giá vốn xuất</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(detailItemsQuery.data ?? []).map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2">
                      <p className="font-medium text-ink">{item.product_name_snapshot ?? '—'}</p>
                      <p className="font-mono text-[11px] text-ink-muted">{item.sku_code_snapshot}</p>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatQty(Number(item.entered_quantity))} {item.unit_name_snapshot}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {item.cogs_total_snapshot != null ? formatVnd(item.cogs_total_snapshot) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(reverseDoc)}
        onClose={() => setReverseDoc(null)}
        title={reverseDoc ? `Đảo phiếu xuất ${reverseDoc.doc_number}` : 'Đảo phiếu xuất'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            reverseMutation.mutate();
          }}
        >
          <Input
            label="Lý do đảo phiếu"
            required
            placeholder="Nhập nhầm số lượng xuất..."
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReverseDoc(null)}>
              Hủy
            </Button>
            <Button type="submit" variant="danger" isLoading={reverseMutation.isPending}>
              Xác nhận đảo phiếu
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
