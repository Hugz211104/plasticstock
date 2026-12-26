import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Eye, Minus, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { createAndPostStockDocument, queryKeys, requireSupabase } from '@/lib/api';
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
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';
import type { Database } from '@/types/database.types';

type DocRow = Database['public']['Tables']['stock_documents']['Row'];
type DocItemRow = Database['public']['Tables']['stock_document_items']['Row'];

interface ReceiptDraftLine {
  key: string;
  sku_id: string;
  unit_id: string;
  quantity: string;
  unit_price: string;
  wholesale_price: string;
  retail_price: string;
}

const STATUS_BADGE: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  draft: { label: 'Nháp', tone: 'neutral' },
  posted: { label: 'Đã ghi sổ', tone: 'success' },
  reversed: { label: 'Đã đảo', tone: 'danger' },
  cancelled: { label: 'Đã hủy', tone: 'warning' },
};

export function ReceiptsPage() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [createOpen, setCreateOpen] = useState(false);
  const [detailDoc, setDetailDoc] = useState<DocRow | null>(null);
  const [reverseDoc, setReverseDoc] = useState<DocRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [payDoc, setPayDoc] = useState<DocRow | null>(null);
  const [paySupplierAmt, setPaySupplierAmt] = useState('');
  const [paySupplierMethod, setPaySupplierMethod] = useState('bank_transfer');
  const [paySupplierNote, setPaySupplierNote] = useState('');

  // Form state
  const [supplierId, setSupplierId] = useState('');
  const [note, setNote] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [payMethod, setPayMethod] = useState('bank_transfer');
  const [lines, setLines] = useState<ReceiptDraftLine[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const receiptsQuery = useQuery({
    queryKey: queryKeys.documents('receive'),
    queryFn: async () => {
      const supabase = requireSupabase();
      const [docsRes, supRes] = await Promise.all([
        supabase
          .from('stock_documents')
          .select('*')
          .eq('doc_type', 'receive')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase.from('suppliers').select('id, code, name, is_active').order('name', { ascending: true }),
      ]);
      if (docsRes.error) throw docsRes.error;
      if (supRes.error) throw supRes.error;
      const supMap = new Map(supRes.data.map((s) => [s.id, s.name]));
      return {
        docs: docsRes.data,
        suppliers: supRes.data,
        supMap,
      };
    },
  });

  const skuUnitsQuery = useQuery({
    queryKey: ['receipt-sku-units'],
    enabled: createOpen,
    queryFn: async () => {
      const supabase = requireSupabase();
      const [skusRes, convRes, unitsRes] = await Promise.all([
        supabase.from('product_skus').select('id, sku_code, name, base_unit_id').eq('is_active', true).order('sku_code'),
        supabase.from('sku_unit_conversions').select('*').eq('is_active', true),
        supabase.from('units').select('id, name'),
      ]);
      if (skusRes.error) throw skusRes.error;
      if (convRes.error) throw convRes.error;
      if (unitsRes.error) throw unitsRes.error;

      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));
      return skusRes.data.map((s) => {
        const skuConvs = convRes.data.filter((c) => c.sku_id === s.id);
        const baseConv = skuConvs.find((c) => c.unit_id === s.base_unit_id) ?? null;
        return {
          ...s,
          base_unit_name: unitMap.get(s.base_unit_id) ?? '—',
          baseConvId: baseConv?.id ?? null,
          retailPrice: baseConv?.selling_price ?? null,
          purchaseUnits: skuConvs
            .filter((c) => c.is_purchase_unit)
            .map((c) => ({
              conv_id: c.id,
              unit_id: c.unit_id,
              unit_name: unitMap.get(c.unit_id) ?? '—',
              factor_to_base: Number(c.factor_to_base),
              selling_price: c.selling_price,
            })),
        };
      });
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
      if (lines.length === 0) throw new Error('Vui lòng thêm ít nhất 1 dòng hàng hóa.');

      const parsedLines = lines.map((line) => {
        const qty = Number(line.quantity);
        const price = Math.round(Number(line.unit_price));
        if (!line.sku_id || !line.unit_id) throw new Error('Vui lòng chọn đầy đủ sản phẩm và đơn vị nhập.');
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('Số lượng nhập phải lớn hơn 0.');
        if (!Number.isFinite(price) || price < 0) throw new Error('Đơn giá nhập không hợp lệ.');
        return {
          sku_id: line.sku_id,
          unit_id: line.unit_id,
          entered_quantity: qty,
          unit_price_snapshot: price,
        };
      });

      const initPay = Math.round(Number(paidAmount || '0'));
      if (!Number.isFinite(initPay) || initPay < 0) {
        throw new Error('Số tiền trả nhà cung cấp không hợp lệ.');
      }

      const res = await createAndPostStockDocument({
        doc_type: 'receive',
        supplier_id: supplierId || null,
        note,
        created_by: user.id,
        lines: parsedLines,
        initial_payment: initPay > 0 ? { amount: initPay, method: payMethod } : null,
      });

      // If ADMIN adjusted wholesale (purchase unit) or retail (base unit) selling prices during receipt, sync them
      if (isAdmin) {
        const supabase = requireSupabase();
        const catalog = skuUnitsQuery.data ?? [];
        for (const line of lines) {
          const skuObj = catalog.find((s) => s.id === line.sku_id);
          if (!skuObj) continue;
          const pUnit = skuObj.purchaseUnits.find((u) => u.unit_id === line.unit_id);

          if (pUnit && line.wholesale_price.trim() !== '') {
            const newWholesale = Math.round(Number(line.wholesale_price));
            if (Number.isFinite(newWholesale) && newWholesale >= 0 && newWholesale !== pUnit.selling_price) {
              await supabase
                .from('sku_unit_conversions')
                .update({ selling_price: newWholesale, is_sales_unit: true })
                .eq('id', pUnit.conv_id);
            }
          }

          if (skuObj.baseConvId && line.retail_price.trim() !== '' && line.unit_id !== skuObj.base_unit_id) {
            const newRetail = Math.round(Number(line.retail_price));
            if (Number.isFinite(newRetail) && newRetail >= 0 && newRetail !== skuObj.retailPrice) {
              await supabase
                .from('sku_unit_conversions')
                .update({ selling_price: newRetail, is_sales_unit: true })
                .eq('id', skuObj.baseConvId);
            }
          }
        }
      }

      return res;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents('receive') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryLedger });
      void queryClient.invalidateQueries({ queryKey: queryKeys.skus });
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success(`Đã ghi sổ phiếu nhập ${res.doc_number}, cập nhật tồn kho WAC và bảng giá bán.`);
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents('receive') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryLedger });
      toast.success('Đã đảo phiếu nhập và hoàn tác tồn kho thành công.');
      setReverseDoc(null);
      setReverseReason('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const paySupplierMutation = useMutation({
    mutationFn: async () => {
      if (!payDoc) return;
      const amount = Math.round(Number(paySupplierAmt));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Số tiền chi trả nhà cung cấp phải lớn hơn 0.');
      }
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('record_payment', {
        p_document_id: payDoc.id,
        p_amount: amount,
        p_payment_method: paySupplierMethod,
        p_idempotency_key: createIdempotencyKey(),
        p_note: paySupplierNote.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents('receive') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers });
      toast.success('Đã ghi nhận chi trả công nợ nhà cung cấp.');
      setPayDoc(null);
      setPaySupplierAmt('');
      setPaySupplierNote('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const estimatedTotal = lines.reduce((sum, l) => {
    const q = Number(l.quantity) || 0;
    const p = Number(l.unit_price) || 0;
    return sum + Math.round(q * p);
  }, 0);

  const openCreateModal = () => {
    setSupplierId('');
    setNote('');
    setPaidAmount('0');
    setPayMethod('bank_transfer');
    setLines([
      {
        key: String(Date.now()),
        sku_id: '',
        unit_id: '',
        quantity: '1',
        unit_price: '0',
        wholesale_price: '',
        retail_price: '',
      },
    ]);
    setFormError(null);
    setCreateOpen(true);
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: `${Date.now()}-${prev.length}`,
        sku_id: '',
        unit_id: '',
        quantity: '1',
        unit_price: '0',
        wholesale_price: '',
        retail_price: '',
      },
    ]);
  };

  const updateLine = (key: string, patch: Partial<ReceiptDraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const columns: Column<DocRow>[] = [
    {
      key: 'doc_number',
      header: 'Số phiếu',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.doc_number}</span>,
    },
    {
      key: 'supplier',
      header: 'Nhà cung cấp',
      render: (r) => (
        <span className="text-sm text-ink">
          {r.supplier_id ? receiptsQuery.data?.supMap.get(r.supplier_id) ?? '—' : 'Nhập lẻ'}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Tổng tiền nhập',
      align: 'right',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{formatVnd(r.total_amount)}</span>,
    },
    {
      key: 'paid',
      header: 'Đã thanh toán',
      align: 'right',
      render: (r) => (
        <div className="text-right">
          <p className="font-mono text-xs text-ink">{formatVnd(r.paid_amount)}</p>
          <p className="text-[11px] text-ink-muted">
            {r.payment_status === 'paid' ? 'Đã trả đủ' : r.payment_status === 'partial' ? 'Trả một phần' : 'Chưa trả'}
          </p>
        </div>
      ),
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
          {isAdmin && r.status === 'posted' && (r.payment_status === 'unpaid' || r.payment_status === 'partial') && (
            <Button
              size="sm"
              onClick={() => {
                setPayDoc(r);
                setPaySupplierAmt(String(Math.max(0, r.total_amount - r.paid_amount)));
                setPaySupplierMethod('bank_transfer');
                setPaySupplierNote('');
              }}
            >
              <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
              Trả nợ
            </Button>
          )}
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

  const skus = skuUnitsQuery.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Nghiệp vụ kho</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Phiếu nhập kho</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Nhập hàng theo thùng/đơn vị quy đổi, tự động cộng tồn kho cơ bản và tính lại giá vốn bình quân (WAC).
          </p>
        </div>
        <Button onClick={openCreateModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tạo phiếu nhập
        </Button>
      </div>

      <Card padding="sm">
        {receiptsQuery.isLoading ? (
          <LoadingState label="Đang tải danh sách phiếu nhập..." />
        ) : receiptsQuery.isError ? (
          <ErrorState
            message={mapAppError(receiptsQuery.error).userMessage}
            onRetry={() => void receiptsQuery.refetch()}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={receiptsQuery.data?.docs ?? []}
            rowKey={(r) => r.id}
            emptyTitle="Chưa có phiếu nhập kho nào"
            emptyDescription="Nhấn 'Tạo phiếu nhập' để nhập lô hàng nhựa đầu tiên vào kho."
          />
        )}
      </Card>

      {/* Create Receipt Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo & Ghi sổ phiếu nhập kho"
        description="Hệ thống sẽ quy đổi số lượng về đơn vị cơ bản và cập nhật giá vốn WAC trong 1 giao dịch nguyên tử."
        size="xl"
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

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Nhà cung cấp"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              placeholder="-- Nhập lẻ / Không chọn --"
              options={(receiptsQuery.data?.suppliers ?? [])
                .filter((s) => s.is_active)
                .map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))}
            />
            <Input label="Ghi chú" placeholder="Số hóa đơn NCC, lô hàng..." value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Danh sách hàng nhập</p>
              <Button size="sm" variant="outline" onClick={addLine}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Thêm dòng
              </Button>
            </div>

            {lines.map((line) => {
              const skuObj = skus.find((s) => s.id === line.sku_id);
              const unitOptions = skuObj?.purchaseUnits ?? [];
              const selectedUnit = unitOptions.find((u) => u.unit_id === line.unit_id);
              const importPrice = Number(line.unit_price) || 0;
              const factor = selectedUnit?.factor_to_base ?? 1;
              const unitCostPerBase = factor > 0 ? Math.round(importPrice / factor) : 0;
              const wholesaleNum = Number(line.wholesale_price) || 0;
              const retailNum = Number(line.retail_price) || 0;

              const lineQty = Number(line.quantity) || 0;
              const lineTotalEst = Math.round(lineQty * importPrice);

              return (
                <div key={line.key} className="space-y-2.5 rounded-md border border-border bg-surface-muted p-3">
                  <div className="grid gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:hidden">
                        Sản phẩm
                      </span>
                      <select
                        aria-label="Chọn sản phẩm"
                        value={line.sku_id}
                        onChange={(e) => {
                          const nextSku = skus.find((s) => s.id === e.target.value);
                          const firstUnit = nextSku?.purchaseUnits[0];
                          updateLine(line.key, {
                            sku_id: e.target.value,
                            unit_id: firstUnit?.unit_id ?? '',
                            wholesale_price: firstUnit?.selling_price != null ? String(firstUnit.selling_price) : '',
                            retail_price: nextSku?.retailPrice != null ? String(nextSku.retailPrice) : '',
                          });
                        }}
                        className="h-11 w-full rounded-md border border-border-strong bg-surface px-2.5 text-xs text-ink"
                      >
                        <option value="">-- Chọn SKU --</option>
                        {skus.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.sku_code} — {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:hidden">
                        Đơn vị nhập
                      </span>
                      <select
                        aria-label="Đơn vị nhập"
                        value={line.unit_id}
                        onChange={(e) => {
                          const nextU = unitOptions.find((u) => u.unit_id === e.target.value);
                          updateLine(line.key, {
                            unit_id: e.target.value,
                            wholesale_price: nextU?.selling_price != null ? String(nextU.selling_price) : '',
                          });
                        }}
                        className="h-11 w-full rounded-md border border-border-strong bg-surface px-2.5 text-xs text-ink"
                      >
                        <option value="">-- ĐV nhập --</option>
                        {unitOptions.map((u) => (
                          <option key={u.unit_id} value={u.unit_id}>
                            {u.unit_name} (×{formatQty(u.factor_to_base)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:col-span-4 sm:grid-cols-2">
                      <div>
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:hidden">
                          Số lượng nhập
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Giảm số lượng nhập"
                            onClick={() => updateLine(line.key, { quantity: String(Math.max(1, lineQty - 1)) })}
                            className="flex h-11 w-9 shrink-0 items-center justify-center rounded border border-border-strong bg-surface text-ink hover:bg-rail cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            aria-label="Số lượng"
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min={0.001}
                            placeholder="SL"
                            value={line.quantity}
                            onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                            className="h-11 w-full rounded-md border border-border-strong bg-surface px-2 text-center font-mono text-xs text-ink"
                          />
                          <button
                            type="button"
                            aria-label="Tăng số lượng nhập"
                            onClick={() => updateLine(line.key, { quantity: String(lineQty + 1) })}
                            className="flex h-11 w-9 shrink-0 items-center justify-center rounded border border-border-strong bg-surface text-ink hover:bg-rail cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div>
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:hidden">
                          Giá nhập (VND)
                        </span>
                        <input
                          aria-label="Đơn giá nhập VND"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          placeholder="Giá nhập"
                          value={line.unit_price}
                          onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                          className="h-11 w-full rounded-md border border-border-strong bg-surface px-2.5 font-mono text-xs text-ink"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:col-span-1 sm:justify-end">
                      <span className="font-mono text-xs font-semibold text-primary sm:hidden">
                        Thành tiền: {formatVnd(lineTotalEst)}
                      </span>
                      <button
                        type="button"
                        aria-label="Xóa dòng"
                        disabled={lines.length <= 1}
                        onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                        className="rounded p-2.5 text-ink-muted hover:bg-danger-soft hover:text-danger disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {skuObj && selectedUnit && (
                    <div className="flex flex-col gap-2 rounded border border-border/80 bg-surface px-3 py-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-ink-muted">
                        <span>
                          Quy đổi: <strong className="font-mono text-ink">1 {selectedUnit.unit_name} = {formatQty(factor)} {skuObj.base_unit_name}</strong>
                        </span>
                        <span>
                          Giá vốn ước tính:{' '}
                          <strong className="font-mono text-ink">
                            {formatVnd(unitCostPerBase)} / {skuObj.base_unit_name}
                          </strong>
                        </span>
                      </div>

                      {isAdmin && (
                        <div className="grid gap-2 border-t border-border/60 pt-2 sm:grid-cols-2">
                          <label className="space-y-1">
                            <span className="block font-medium text-ink">
                              Giá bán sỉ / {selectedUnit.unit_name} (VND)
                              {wholesaleNum > 0 && importPrice > 0 && (
                                <span className={`ml-1.5 font-mono ${wholesaleNum >= importPrice ? 'text-primary' : 'text-danger'}`}>
                                  ({wholesaleNum >= importPrice ? '+' : ''}
                                  {formatVnd(wholesaleNum - importPrice)}/{selectedUnit.unit_name})
                                </span>
                              )}
                            </span>
                            <input
                              type="number"
                              min={0}
                              placeholder="Ví dụ: 270000"
                              value={line.wholesale_price}
                              onChange={(e) => updateLine(line.key, { wholesale_price: e.target.value })}
                              className="h-9 w-full rounded border border-border-strong bg-surface px-2.5 font-mono text-xs text-ink"
                            />
                          </label>

                          {line.unit_id !== skuObj.base_unit_id && skuObj.baseConvId && (
                            <label className="space-y-1">
                              <span className="block font-medium text-ink">
                                Giá bán lẻ / {skuObj.base_unit_name} (VND)
                                {retailNum > 0 && unitCostPerBase > 0 && (
                                  <span className={`ml-1.5 font-mono ${retailNum >= unitCostPerBase ? 'text-primary' : 'text-danger'}`}>
                                    ({retailNum >= unitCostPerBase ? '+' : ''}
                                    {formatVnd(retailNum - unitCostPerBase)}/{skuObj.base_unit_name})
                                  </span>
                                )}
                              </span>
                              <input
                                type="number"
                                min={0}
                                placeholder="Ví dụ: 3000"
                                value={line.retail_price}
                                onChange={(e) => updateLine(line.key, { retail_price: e.target.value })}
                                className="h-9 w-full rounded border border-border-strong bg-surface px-2.5 font-mono text-xs text-ink"
                              />
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={addLine}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Thêm dòng hàng nhập
            </Button>
          </div>

          <div className="grid gap-4 rounded-md border border-border bg-surface-muted p-4 sm:grid-cols-3">
            <div>
              <p className="text-xs text-ink-muted">Tổng giá trị phiếu nhập</p>
              <p className="mt-1 font-mono text-lg font-semibold text-primary">{formatVnd(estimatedTotal)}</p>
            </div>
            <Input
              label="Thanh toán ngay cho NCC (VND)"
              type="number"
              min={0}
              max={estimatedTotal}
              value={paidAmount}
              onChange={(e) => setPaidAmount(e.target.value)}
            />
            <Select
              label="Phương thức"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              options={[
                { value: 'bank_transfer', label: 'Chuyển khoản' },
                { value: 'cash', label: 'Tiền mặt' },
              ]}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Ghi sổ phiếu nhập
            </Button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc ? `Chi tiết phiếu nhập ${detailDoc.doc_number}` : 'Chi tiết phiếu'}
        size="lg"
      >
        {detailDoc && (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-md border border-border bg-surface-muted p-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-ink-muted">Ngày tạo:</span>
                <p className="font-mono font-medium text-ink">{formatDateTime(detailDoc.created_at)}</p>
              </div>
              <div>
                <span className="text-ink-muted">Tổng tiền:</span>
                <p className="font-mono font-semibold text-primary">{formatVnd(detailDoc.total_amount)}</p>
              </div>
              <div>
                <span className="text-ink-muted">Đã thanh toán:</span>
                <p className="font-mono font-medium text-ink">{formatVnd(detailDoc.paid_amount)}</p>
              </div>
            </div>
            {detailItemsQuery.isLoading ? (
              <LoadingState label="Đang tải dòng hàng hóa..." />
            ) : (
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-surface-muted text-ink-muted">
                    <tr>
                      <th className="px-3 py-2">Sản phẩm (Snapshot)</th>
                      <th className="px-3 py-2 text-right">SL nhập</th>
                      <th className="px-3 py-2 text-right">Quy đổi cơ bản</th>
                      <th className="px-3 py-2 text-right">Đơn giá</th>
                      <th className="px-3 py-2 text-right">Thành tiền</th>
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
                        <td className="px-3 py-2 text-right font-mono text-ink-muted">
                          {item.base_quantity ? formatQty(Number(item.base_quantity)) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {item.unit_price_snapshot != null ? formatVnd(item.unit_price_snapshot) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{formatVnd(item.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Pay Supplier Modal */}
      <Modal
        open={Boolean(payDoc)}
        onClose={() => setPayDoc(null)}
        title={payDoc ? `Trả công nợ NCC — ${payDoc.doc_number}` : 'Trả công nợ NCC'}
      >
        {payDoc && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              paySupplierMutation.mutate();
            }}
          >
            <div className="rounded-md border border-border bg-surface-muted p-3 text-xs">
              <p>
                Còn phải trả NCC:{' '}
                <strong className="font-mono text-warning">
                  {formatVnd(Math.max(0, payDoc.total_amount - payDoc.paid_amount))}
                </strong>
              </p>
            </div>
            <Input
              label="Số tiền chi trả (VND)"
              type="number"
              min={1}
              max={Math.max(0, payDoc.total_amount - payDoc.paid_amount)}
              required
              value={paySupplierAmt}
              onChange={(e) => setPaySupplierAmt(e.target.value)}
            />
            <Select
              label="Phương thức thanh toán"
              value={paySupplierMethod}
              onChange={(e) => setPaySupplierMethod(e.target.value)}
              options={[
                { value: 'bank_transfer', label: 'Chuyển khoản' },
                { value: 'cash', label: 'Tiền mặt' },
              ]}
            />
            <Input
              label="Ghi chú"
              placeholder="Chuyển khoản đợt 2 cho NCC..."
              value={paySupplierNote}
              onChange={(e) => setPaySupplierNote(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPayDoc(null)}>
                Hủy
              </Button>
              <Button type="submit" isLoading={paySupplierMutation.isPending}>
                Xác nhận chi trả
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reverse Modal */}
      <Modal
        open={Boolean(reverseDoc)}
        onClose={() => setReverseDoc(null)}
        title={reverseDoc ? `Đảo phiếu nhập ${reverseDoc.doc_number}` : 'Đảo phiếu nhập'}
        description="Thao tác này tạo chứng từ đảo bù trừ tồn kho, giá vốn và hoàn lại mọi thanh toán liên quan (bất biến)."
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
            placeholder="Nhập sai số lượng thùng, nhà cung cấp giao nhầm mã..."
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
