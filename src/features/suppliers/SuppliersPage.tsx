import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Eye, Pencil, Phone, Plus, Search, Undo2 } from 'lucide-react';
import { requireSupabase, queryKeys } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime, formatVnd } from '@/utils/format';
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
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [detailSupplier, setDetailSupplier] = useState<SupplierRow | null>(null);
  const [returnSupplier, setReturnSupplier] = useState<SupplierRow | null>(null);
  const [retSkuId, setRetSkuId] = useState('');
  const [retUnitId, setRetUnitId] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retUnitPrice, setRetUnitPrice] = useState('');
  const [retRefundMethod, setRetRefundMethod] = useState<'debt_offset' | 'cash' | 'bank_transfer'>('debt_offset');
  const [retReason, setRetReason] = useState('');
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
      const [supRes, docsRes] = await Promise.all([
        supabase.from('suppliers').select('*').order('code', { ascending: true }),
        supabase
          .from('stock_documents')
          .select('id, doc_number, supplier_id, total_amount, paid_amount, payment_status, created_at')
          .eq('doc_type', 'receive')
          .eq('status', 'posted')
          .order('created_at', { ascending: false })
          .limit(300),
      ]);
      if (supRes.error) throw supRes.error;
      if (docsRes.error) throw docsRes.error;

      const totalImportBySup = new Map<string, number>();
      const payableBySup = new Map<string, number>();
      const receiptCountBySup = new Map<string, number>();

      for (const d of docsRes.data) {
        if (!d.supplier_id) continue;
        totalImportBySup.set(d.supplier_id, (totalImportBySup.get(d.supplier_id) ?? 0) + d.total_amount);
        receiptCountBySup.set(d.supplier_id, (receiptCountBySup.get(d.supplier_id) ?? 0) + 1);
        const remain = Math.max(0, d.total_amount - d.paid_amount);
        payableBySup.set(d.supplier_id, (payableBySup.get(d.supplier_id) ?? 0) + remain);
      }

      return {
        suppliers: supRes.data,
        receipts: docsRes.data,
        totalImportBySup,
        payableBySup,
        receiptCountBySup,
      };
    },
  });

  const detailQuery = useQuery({
    queryKey: ['supplier-detail', detailSupplier?.id],
    enabled: Boolean(detailSupplier),
    queryFn: async () => {
      if (!detailSupplier) return { skus: [] as { sku_code: string; name: string; times: number }[], payments: [] as Database['public']['Tables']['payments']['Row'][] };
      const supabase = requireSupabase();
      const supReceipts = (suppliersQuery.data?.receipts ?? []).filter((r) => r.supplier_id === detailSupplier.id);
      const docIds = supReceipts.map((r) => r.id);

      const [itemsRes, payRes] = await Promise.all([
        docIds.length > 0
          ? supabase
              .from('stock_document_items')
              .select('sku_code_snapshot, product_name_snapshot')
              .in('document_id', docIds)
          : Promise.resolve({ data: [], error: null }),
        isAdmin
          ? supabase
              .from('payments')
              .select('*')
              .eq('supplier_id', detailSupplier.id)
              .order('paid_at', { ascending: false })
              .limit(50)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (itemsRes.error) throw itemsRes.error;
      if (payRes.error) throw payRes.error;

      const skuFreq = new Map<string, { sku_code: string; name: string; times: number }>();
      for (const item of itemsRes.data ?? []) {
        const key = item.sku_code_snapshot ?? '—';
        const cur = skuFreq.get(key) ?? { sku_code: key, name: item.product_name_snapshot ?? '—', times: 0 };
        cur.times += 1;
        skuFreq.set(key, cur);
      }

      return {
        skus: Array.from(skuFreq.values()).sort((a, b) => b.times - a.times),
        payments: payRes.data ?? [],
      };
    },
  });

  const returnCatalogQuery = useQuery({
    queryKey: ['supplier-return-catalog'],
    enabled: Boolean(returnSupplier),
    queryFn: async () => {
      const supabase = requireSupabase();
      const [skuRes, convRes, unitRes] = await Promise.all([
        supabase.from('product_skus').select('id, sku_code, name, base_unit_id').eq('is_active', true).order('sku_code'),
        supabase.from('sku_unit_conversions').select('sku_id, unit_id, factor_to_base').eq('is_active', true),
        supabase.from('units').select('id, name'),
      ]);
      if (skuRes.error) throw skuRes.error;
      if (convRes.error) throw convRes.error;
      if (unitRes.error) throw unitRes.error;
      const unitMap = new Map(unitRes.data.map((u) => [u.id, u.name]));
      return { skus: skuRes.data, conversions: convRes.data, unitMap };
    },
  });

  const supplierReturnMutation = useMutation({
    mutationFn: async () => {
      if (!returnSupplier) return;
      if (!retSkuId || !retUnitId) throw new Error('Vui lòng chọn sản phẩm và đơn vị trả.');
      const qty = Number(retQty);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('Số lượng trả NCC phải lớn hơn 0.');
      if (retReason.trim().length < 2) throw new Error('Vui lòng nhập lý do trả hàng về NCC.');
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('create_supplier_return', {
        p_supplier_id: returnSupplier.id,
        p_items: [
          {
            sku_id: retSkuId,
            unit_id: retUnitId,
            quantity: qty,
            unit_price: retUnitPrice ? Math.max(0, Math.round(Number(retUnitPrice))) : 0,
          },
        ],
        p_refund_method: retRefundMethod,
        p_reason: retReason.trim(),
        p_idempotency_key: createIdempotencyKey(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success('Đã lập phiếu trả hàng nhà cung cấp, trừ tồn kho và ghi sổ bất biến.');
      setReturnSupplier(null);
      setRetSkuId('');
      setRetUnitId('');
      setRetQty('1');
      setRetUnitPrice('');
      setRetReason('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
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
    const list = suppliersQuery.data?.suppliers ?? [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        (s.phone ?? '').toLowerCase().includes(q),
    );
  }, [suppliersQuery.data?.suppliers, search]);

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

  const detailReceipts = useMemo(
    () => (detailSupplier ? (suppliersQuery.data?.receipts ?? []).filter((r) => r.supplier_id === detailSupplier.id) : []),
    [detailSupplier, suppliersQuery.data?.receipts],
  );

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
      header: 'Liên hệ nhanh',
      render: (r) =>
        r.phone ? (
          <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline">
            <Phone className="h-3 w-3" aria-hidden="true" />
            {r.phone}
          </a>
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        ),
    },
    {
      key: 'import',
      header: 'Tổng nhập / Nợ NCC',
      align: 'right',
      render: (r) => {
        const total = suppliersQuery.data?.totalImportBySup.get(r.id) ?? 0;
        const debt = suppliersQuery.data?.payableBySup.get(r.id) ?? 0;
        return (
          <div className="text-right font-mono text-xs">
            <p className="font-semibold text-ink">{formatVnd(total)}</p>
            {debt > 0 && <p className="text-[11px] text-warning">Nợ: {formatVnd(debt)}</p>}
          </div>
        );
      },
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
        <div className="flex flex-wrap justify-end gap-1">
          <Button size="sm" variant="outline" onClick={() => setDetailSupplier(r)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Chi tiết
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setReturnSupplier(r);
              setRetSkuId('');
              setRetUnitId('');
              setRetQty('1');
              setRetUnitPrice('');
              setRetRefundMethod('debt_offset');
              setRetReason('');
            }}
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            Trả hàng
          </Button>
          <Button size="sm" variant="ghost" onClick={() => openEdit(r)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Sửa
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={toggleMutation.isPending}
            onClick={() => toggleMutation.mutate(r)}
          >
            {r.is_active ? 'Ẩn' : 'Bật'}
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
            Quản lý xưởng nhựa, đại lý sỉ, lịch sử nhập hàng, công nợ phải trả và sản phẩm thường nhập.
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

      {/* Supplier Detail Modal */}
      <Modal
        open={Boolean(detailSupplier)}
        onClose={() => setDetailSupplier(null)}
        title={detailSupplier ? `${detailSupplier.code} — ${detailSupplier.name}` : 'Chi tiết nhà cung cấp'}
        description={detailSupplier?.address ?? undefined}
        size="xl"
      >
        {detailSupplier && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border border-border bg-surface-muted p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Tổng giá trị nhập</p>
                <p className="mt-1 font-mono text-lg font-semibold text-primary">
                  {formatVnd(suppliersQuery.data?.totalImportBySup.get(detailSupplier.id) ?? 0)}
                </p>
                <p className="text-[11px] text-ink-muted">{detailReceipts.length} phiếu nhập</p>
              </div>
              <div className="rounded-md border border-border bg-surface-muted p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Công nợ phải trả NCC</p>
                <p className="mt-1 font-mono text-lg font-semibold text-warning">
                  {formatVnd(suppliersQuery.data?.payableBySup.get(detailSupplier.id) ?? 0)}
                </p>
                <p className="text-[11px] text-ink-muted">SĐT: {detailSupplier.phone ?? 'Chưa có'}</p>
              </div>
              <div className="rounded-md border border-border bg-surface-muted p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Ghi chú hợp tác</p>
                <p className="mt-1 text-xs text-ink">{detailSupplier.note || 'Không có ghi chú'}</p>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Sản phẩm thường nhập từ NCC này ({detailQuery.data?.skus.length ?? 0})
              </h3>
              {detailQuery.isLoading ? (
                <LoadingState label="Đang tải danh sách sản phẩm..." />
              ) : (detailQuery.data?.skus.length ?? 0) === 0 ? (
                <p className="rounded border border-border p-3 text-xs text-ink-muted">Chưa có sản phẩm nhập từ NCC này.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(detailQuery.data?.skus ?? []).map((s) => (
                    <Badge key={s.sku_code} tone="neutral">
                      {s.sku_code} · {s.name} ({s.times} lần)
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Lịch sử phiếu nhập ({detailReceipts.length})
              </h3>
              {detailReceipts.length === 0 ? (
                <p className="rounded border border-border p-3 text-xs text-ink-muted">Chưa có phiếu nhập nào.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-surface-muted text-ink-muted">
                      <tr>
                        <th className="px-3 py-2">Số phiếu</th>
                        <th className="px-3 py-2">Ngày nhập</th>
                        <th className="px-3 py-2 text-right">Tổng nhập</th>
                        <th className="px-3 py-2 text-right">Còn nợ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detailReceipts.map((r) => {
                        const remain = Math.max(0, r.total_amount - r.paid_amount);
                        return (
                          <tr key={r.id}>
                            <td className="px-3 py-2 font-mono font-semibold text-ink">{r.doc_number}</td>
                            <td className="px-3 py-2 font-mono text-ink-muted">{formatDateTime(r.created_at)}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatVnd(r.total_amount)}</td>
                            <td className={`px-3 py-2 text-right font-mono font-semibold ${remain > 0 ? 'text-warning' : 'text-success'}`}>
                              {remain > 0 ? formatVnd(remain) : 'Đã trả đủ'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {isAdmin && (
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Lịch sử thanh toán cho NCC ({detailQuery.data?.payments.length ?? 0})
                </h3>
                {(detailQuery.data?.payments.length ?? 0) === 0 ? (
                  <p className="rounded border border-border p-3 text-xs text-ink-muted">Chưa có khoản thanh toán nào.</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto rounded-md border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-surface-muted text-ink-muted">
                        <tr>
                          <th className="px-3 py-2">Thời gian</th>
                          <th className="px-3 py-2">Phương thức</th>
                          <th className="px-3 py-2 text-right">Số tiền</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {(detailQuery.data?.payments ?? []).map((p) => (
                          <tr key={p.id}>
                            <td className="px-3 py-2 font-mono text-ink-muted">{formatDateTime(p.paid_at)}</td>
                            <td className="px-3 py-2">{p.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold">{formatVnd(p.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Supplier Return Modal */}
      <Modal
        open={Boolean(returnSupplier)}
        onClose={() => setReturnSupplier(null)}
        title={returnSupplier ? `Trả hàng về NCC — ${returnSupplier.name}` : 'Trả hàng nhà cung cấp'}
        description="Xuất trả hàng lỗi/sai quy cách về NCC, tự động trừ tồn kho theo giá vốn bình quân (WAC)."
      >
        {returnSupplier && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              supplierReturnMutation.mutate();
            }}
          >
            <Select
              label="Sản phẩm cần trả"
              required
              placeholder="— Chọn sản phẩm —"
              value={retSkuId}
              onChange={(e) => {
                const nextSkuId = e.target.value;
                setRetSkuId(nextSkuId);
                const sku = returnCatalogQuery.data?.skus.find((s) => s.id === nextSkuId);
                setRetUnitId(sku?.base_unit_id ?? '');
              }}
              options={(returnCatalogQuery.data?.skus ?? []).map((s) => ({
                value: s.id,
                label: `${s.sku_code} — ${s.name}`,
              }))}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Đơn vị trả"
                required
                value={retUnitId}
                onChange={(e) => setRetUnitId(e.target.value)}
                options={(() => {
                  if (!retSkuId || !returnCatalogQuery.data) return [];
                  const sku = returnCatalogQuery.data.skus.find((s) => s.id === retSkuId);
                  const convs = returnCatalogQuery.data.conversions.filter((c) => c.sku_id === retSkuId);
                  const unitIds = new Set<string>([
                    ...(sku ? [sku.base_unit_id] : []),
                    ...convs.map((c) => c.unit_id),
                  ]);
                  return Array.from(unitIds).map((uid) => ({
                    value: uid,
                    label: returnCatalogQuery.data?.unitMap.get(uid) ?? '—',
                  }));
                })()}
              />
              <Input
                label="Số lượng trả"
                type="number"
                step="any"
                min={0.001}
                required
                value={retQty}
                onChange={(e) => setRetQty(e.target.value)}
              />
              <Input
                label="Đơn giá trả (để trống = WAC)"
                type="number"
                min={0}
                placeholder="Tự tính theo vốn"
                value={retUnitPrice}
                onChange={(e) => setRetUnitPrice(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Xử lý thanh toán"
                value={retRefundMethod}
                onChange={(e) => setRetRefundMethod(e.target.value as 'debt_offset' | 'cash' | 'bank_transfer')}
                options={[
                  { value: 'debt_offset', label: 'Trừ vào công nợ phải trả NCC' },
                  { value: 'cash', label: 'NCC hoàn tiền mặt ngay' },
                  { value: 'bank_transfer', label: 'NCC hoàn chuyển khoản' },
                ]}
              />
              <Input
                label="Lý do trả hàng NCC"
                required
                placeholder="Hàng móp méo, giao sai dung tích..."
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setReturnSupplier(null)}>
                Hủy
              </Button>
              <Button type="submit" isLoading={supplierReturnMutation.isPending}>
                Xác nhận trả hàng NCC
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit/Create Supplier Modal */}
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
