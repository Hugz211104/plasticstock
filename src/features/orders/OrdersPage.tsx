import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CopyPlus, Eye, Printer, RotateCcw, Search, Undo2 } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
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
import type { Database, DiscountType } from '@/types/database.types';

type DocRow = Database['public']['Tables']['stock_documents']['Row'];
type DocItemRow = Database['public']['Tables']['stock_document_items']['Row'];

export interface PosPrefillState {
  sourceDocNumber: string;
  customerId: string;
  lines: {
    sku_id: string;
    unit_id: string;
    quantity: number;
    discount_type: DiscountType;
    discount_value: number;
  }[];
}

type DateRangeFilter = 'today' | '7d' | '30d' | 'all';
type StatusFilter = 'all' | 'posted' | 'reversed';
type PayFilter = 'all' | 'paid' | 'debt';

export function OrdersPage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('30d');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [payFilter, setPayFilter] = useState<PayFilter>('all');

  const [detailDoc, setDetailDoc] = useState<DocRow | null>(null);
  const [payDoc, setPayDoc] = useState<DocRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNote, setPayNote] = useState('');

  const [reverseDoc, setReverseDoc] = useState<DocRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reopenOnPos, setReopenOnPos] = useState(true);

  // Partial Customer Return modal state
  const [returnDoc, setReturnDoc] = useState<DocRow | null>(null);
  const [returnItems, setReturnItems] = useState<DocItemRow[]>([]);
  const [returnQtys, setReturnQtys] = useState<Record<string, string>>({});
  const [returnRefundMethod, setReturnRefundMethod] = useState<'cash' | 'bank_transfer' | 'debt_offset'>('cash');
  const [returnReason, setReturnReason] = useState('');

  const ordersQuery = useQuery({
    queryKey: ['orders-history', dateRange],
    queryFn: async () => {
      const supabase = requireSupabase();
      const now = new Date();
      let fromIso: string | null = null;
      if (dateRange === 'today') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        fromIso = start.toISOString();
      } else if (dateRange === '7d') {
        fromIso = new Date(now.getTime() - 7 * 86400_000).toISOString();
      } else if (dateRange === '30d') {
        fromIso = new Date(now.getTime() - 30 * 86400_000).toISOString();
      }

      let docsReq = supabase
        .from('stock_documents')
        .select('*')
        .eq('doc_type', 'sale')
        .order('created_at', { ascending: false })
        .limit(200);
      if (fromIso) {
        docsReq = docsReq.gte('created_at', fromIso);
      }

      const [docsRes, custRes, staffRes, storeRes] = await Promise.all([
        docsReq,
        supabase.from('customers').select('id, name, phone'),
        supabase.from('user_profiles').select('id, full_name'),
        supabase.from('store_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (docsRes.error) throw docsRes.error;
      if (custRes.error) throw custRes.error;
      if (staffRes.error) throw staffRes.error;
      if (storeRes.error) throw storeRes.error;

      const custMap = new Map(custRes.data.map((c) => [c.id, c]));
      const staffMap = new Map(staffRes.data.map((s) => [s.id, s.full_name]));

      return {
        docs: docsRes.data,
        custMap,
        staffMap,
        store: storeRes.data,
      };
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

  const openPartialReturn = async (doc: DocRow) => {
    try {
      const supabase = requireSupabase();
      const { data: items, error } = await supabase
        .from('stock_document_items')
        .select('*')
        .eq('document_id', doc.id);
      if (error) throw error;
      setReturnItems(items ?? []);
      setReturnQtys(Object.fromEntries((items ?? []).map((it) => [it.id, '0'])));
      setReturnRefundMethod(doc.customer_id && doc.payment_status !== 'paid' ? 'debt_offset' : 'cash');
      setReturnReason('');
      setReturnDoc(doc);
    } catch (err) {
      toast.error(mapAppError(err).userMessage);
    }
  };

  const partialReturnMutation = useMutation({
    mutationFn: async () => {
      if (!returnDoc) return;
      const selected = returnItems
        .map((it) => ({ source_item_id: it.id, quantity: Number(returnQtys[it.id] || '0') }))
        .filter((x) => Number.isFinite(x.quantity) && x.quantity > 0);
      if (selected.length === 0) {
        throw new Error('Vui lòng nhập số lượng trả lớn hơn 0 cho ít nhất một sản phẩm.');
      }
      if (returnReason.trim().length < 2) {
        throw new Error('Vui lòng nhập lý do khách trả hàng.');
      }
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('create_sale_return', {
        p_source_document_id: returnDoc.id,
        p_items: selected,
        p_refund_method: returnRefundMethod,
        p_reason: returnReason.trim(),
        p_idempotency_key: createIdempotencyKey(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success('Đã lập phiếu trả hàng một phần, hoàn tồn kho và ghi sổ bất biến.');
      setReturnDoc(null);
      setReturnItems([]);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const collectPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!payDoc) return;
      const amount = Math.round(Number(payAmount));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Số tiền thu phải lớn hơn 0.');
      }
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('record_payment', {
        p_document_id: payDoc.id,
        p_amount: amount,
        p_payment_method: payMethod,
        p_idempotency_key: createIdempotencyKey(),
        p_note: payNote.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success('Đã ghi nhận thu công nợ cho đơn hàng.');
      setPayDoc(null);
      setPayAmount('');
      setPayNote('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const loadOrderItemsForPos = async (doc: DocRow): Promise<PosPrefillState> => {
    const supabase = requireSupabase();
    const { data, error } = await supabase
      .from('stock_document_items')
      .select('sku_id, unit_id, entered_quantity, discount_type, discount_value')
      .eq('document_id', doc.id);
    if (error) throw error;

    return {
      sourceDocNumber: doc.doc_number,
      customerId: doc.customer_id ?? '',
      lines: (data ?? []).map((item) => ({
        sku_id: item.sku_id,
        unit_id: item.unit_id,
        quantity: Number(item.entered_quantity),
        discount_type: item.discount_type,
        discount_value: Number(item.discount_value),
      })),
    };
  };

  const handleCopyToPos = async (doc: DocRow) => {
    try {
      const prefill = await loadOrderItemsForPos(doc);
      navigate('/pos', { state: { prefill } });
    } catch (err) {
      toast.error(mapAppError(err).userMessage);
    }
  };

  const reverseMutation = useMutation({
    mutationFn: async () => {
      if (!reverseDoc) return null;
      if (reverseReason.trim().length < 3) throw new Error('Vui lòng nhập lý do đảo đơn (tối thiểu 3 ký tự).');
      const prefill = reopenOnPos ? await loadOrderItemsForPos(reverseDoc) : null;
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('reverse_stock_document', {
        p_document_id: reverseDoc.id,
        p_idempotency_key: createIdempotencyKey(),
        p_reason: reverseReason.trim(),
        p_refund_payments: true,
      });
      if (error) throw error;
      return prefill;
    },
    onSuccess: (prefill) => {
      void queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success('Đã đảo đơn cũ, hoàn tồn kho & thanh toán thành công.');
      setReverseDoc(null);
      setReverseReason('');
      if (prefill) {
        navigate('/pos', { state: { prefill } });
      }
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = ordersQuery.data?.docs ?? [];
    const custMap = ordersQuery.data?.custMap;
    return list.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (payFilter === 'paid' && d.payment_status !== 'paid') return false;
      if (payFilter === 'debt' && !(d.status === 'posted' && (d.payment_status === 'unpaid' || d.payment_status === 'partial'))) {
        return false;
      }
      if (!q) return true;
      const cust = d.customer_id ? custMap?.get(d.customer_id) : undefined;
      return (
        d.doc_number.toLowerCase().includes(q) ||
        (cust?.name ?? 'khách lẻ').toLowerCase().includes(q) ||
        (cust?.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [ordersQuery.data, search, statusFilter, payFilter]);

  const summary = useMemo(() => {
    let postedCount = 0;
    let totalRevenue = 0;
    let totalPaid = 0;
    let totalDebt = 0;
    for (const d of filteredDocs) {
      if (d.status === 'posted') {
        postedCount += 1;
        totalRevenue += d.total_amount;
        totalPaid += d.paid_amount;
        totalDebt += Math.max(0, d.total_amount - d.paid_amount);
      }
    }
    return { postedCount, totalRevenue, totalPaid, totalDebt };
  }, [filteredDocs]);

  const storeName = ordersQuery.data?.store?.store_name || 'SONG NGUYÊN — ĐỒ NHỰA DÙNG 1 LẦN';
  const storePhone = ordersQuery.data?.store?.phone || '0934.783.971 - 0799.497.217';
  const storeAddress = ordersQuery.data?.store?.address || 'Số 1416, Đường 23/10, TP. Nha Trang, Khánh Hòa';
  const storeFooter = ordersQuery.data?.store?.receipt_footer || 'Cảm ơn quý khách đã ủng hộ Song Nguyên!';

  const columns: Column<DocRow>[] = [
    {
      key: 'doc',
      header: 'Số đơn',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-ink">{r.doc_number}</p>
          <p className="font-mono text-[11px] text-ink-muted">{formatDateTime(r.created_at)}</p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Khách hàng',
      render: (r) => {
        const cust = r.customer_id ? ordersQuery.data?.custMap.get(r.customer_id) : undefined;
        return (
          <div>
            <p className="font-medium text-ink">{cust?.name ?? 'Khách lẻ'}</p>
            {cust?.phone && <p className="font-mono text-[11px] text-ink-muted">{cust.phone}</p>}
          </div>
        );
      },
    },
    {
      key: 'staff',
      header: 'Người bán',
      render: (r) => (
        <span className="text-xs text-ink-muted">
          {ordersQuery.data?.staffMap.get(r.created_by) ?? '—'}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Tổng đơn / Đã thu',
      align: 'right',
      render: (r) => {
        const debt = r.status === 'posted' ? Math.max(0, r.total_amount - r.paid_amount) : 0;
        return (
          <div className="text-right font-mono text-xs">
            <p className="font-semibold text-ink">{formatVnd(r.total_amount)}</p>
            {debt > 0 ? (
              <p className="text-[11px] text-warning">Còn nợ: {formatVnd(debt)}</p>
            ) : (
              <p className="text-[11px] text-ink-muted">Đã thu: {formatVnd(r.paid_amount)}</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={r.status === 'posted' ? 'success' : r.status === 'reversed' ? 'danger' : 'neutral'}>
            {r.status === 'posted' ? 'Đã ghi sổ' : r.status === 'reversed' ? 'Đã đảo' : r.status}
          </Badge>
          {r.status === 'posted' && r.payment_status !== 'paid' && (
            <Badge tone="warning">{r.payment_status === 'partial' ? 'Trả 1 phần' : 'Công nợ'}</Badge>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) => {
        const hasDebt = r.status === 'posted' && (r.payment_status === 'unpaid' || r.payment_status === 'partial');
        return (
          <div className="flex flex-wrap justify-end gap-1">
            <Button size="sm" variant="outline" onClick={() => setDetailDoc(r)}>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Xem / In
            </Button>
            {hasDebt && (
              <Button
                size="sm"
                onClick={() => {
                  setPayDoc(r);
                  setPayAmount(String(Math.max(0, r.total_amount - r.paid_amount)));
                  setPayMethod('cash');
                  setPayNote('');
                }}
              >
                <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                Thu nợ
              </Button>
            )}
            {r.status === 'posted' && (
              <Button size="sm" variant="outline" onClick={() => void openPartialReturn(r)} title="Khách trả lại một phần hàng của đơn này">
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                Trả hàng lẻ
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void handleCopyToPos(r)} title="Nạp các món của đơn này lên giỏ POS">
              <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Lập lại
            </Button>
            {isAdmin && r.status === 'posted' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setReverseDoc(r);
                  setReverseReason('Nhập dư/nhầm số lượng — đảo đơn để lập lại');
                  setReopenOnPos(true);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                Đảo đơn
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Bán hàng &amp; Công nợ</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Lịch sử đơn hàng</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Tra cứu đơn bán lẻ &amp; bán lô, in lại hóa đơn 80mm, thu công nợ hoặc đảo đơn nhập nhầm để lập lại trong 5 giây.
          </p>
        </div>
        <div className="flex rounded-md border border-border-strong bg-surface p-0.5 text-xs">
          {(
            [
              ['today', 'Hôm nay'],
              ['7d', '7 ngày'],
              ['30d', '30 ngày'],
              ['all', 'Tất cả'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDateRange(key)}
              className={`rounded px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                dateRange === key ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 print:hidden">
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Đơn đã ghi sổ</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink">{summary.postedCount}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Doanh thu thuần</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-primary">{formatVnd(summary.totalRevenue)}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Đã thu tiền</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink">{formatVnd(summary.totalPaid)}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Còn phải thu</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-warning">{formatVnd(summary.totalDebt)}</p>
        </Card>
      </div>

      <Card padding="none" className="print:hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <div className="relative min-w-56 flex-1 max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm số đơn (BH-...), tên hoặc SĐT khách..."
              className="h-10 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <select
            aria-label="Lọc trạng thái đơn"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-10 rounded-md border border-border-strong bg-surface px-3 text-xs text-ink"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="posted">Đã ghi sổ</option>
            <option value="reversed">Đã đảo</option>
          </select>
          <select
            aria-label="Lọc trạng thái thanh toán"
            value={payFilter}
            onChange={(e) => setPayFilter(e.target.value as PayFilter)}
            className="h-10 rounded-md border border-border-strong bg-surface px-3 text-xs text-ink"
          >
            <option value="all">Tất cả thanh toán</option>
            <option value="paid">Đã trả đủ</option>
            <option value="debt">Còn công nợ</option>
          </select>
        </div>

        <div className="p-4">
          {ordersQuery.isLoading ? (
            <LoadingState label="Đang tải lịch sử đơn hàng..." />
          ) : ordersQuery.isError ? (
            <ErrorState
              message={mapAppError(ordersQuery.error).userMessage}
              onRetry={() => void ordersQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={filteredDocs}
              rowKey={(r) => r.id}
              emptyTitle="Chưa có đơn hàng nào khớp bộ lọc"
              emptyDescription="Hoàn tất đơn bán hàng tại quầy POS để theo dõi lịch sử tại đây."
            />
          )}
        </div>
      </Card>

      {/* Dedicated 80mm thermal print block when viewing an order */}
      {detailDoc && (
        <div className="hidden print:block print:w-[72mm] print:mx-auto font-mono text-[11px] text-black">
          <div className="border-b border-dashed border-black pb-2 text-center">
            <p className="text-sm font-bold uppercase">{storeName}</p>
            {storeAddress && <p className="text-[10px]">{storeAddress}</p>}
            {storePhone && <p className="text-[10px]">ĐT: {storePhone}</p>}
            <p className="mt-1 font-semibold">PHIẾU BÁN HÀNG {detailDoc.doc_number}</p>
            <p>{formatDateTime(detailDoc.posted_at ?? detailDoc.created_at)}</p>
          </div>
          <div className="border-b border-dashed border-black py-1.5">
            <p>
              Khách:{' '}
              {detailDoc.customer_id
                ? ordersQuery.data?.custMap.get(detailDoc.customer_id)?.name ?? 'Khách hàng'
                : 'Khách lẻ'}
            </p>
            <p>
              Trạng thái:{' '}
              {detailDoc.status === 'reversed'
                ? 'ĐÃ ĐẢO HỦY'
                : detailDoc.payment_status === 'paid'
                  ? 'Đã thanh toán'
                  : 'Công nợ'}
            </p>
          </div>
          <div className="space-y-1.5 border-b border-dashed border-black py-1.5">
            {(detailItemsQuery.data ?? []).map((item) => (
              <div key={item.id}>
                <p className="font-semibold">{item.product_name_snapshot ?? '—'}</p>
                <div className="flex justify-between">
                  <span>
                    {formatQty(Number(item.entered_quantity))} {item.unit_name_snapshot} ×{' '}
                    {formatVnd(item.unit_price_snapshot ?? 0)}
                  </span>
                  <span>{formatVnd(item.line_total)}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1 pt-1.5">
            <div className="flex justify-between">
              <span>Tạm tính:</span>
              <span>{formatVnd(detailDoc.subtotal_amount)}</span>
            </div>
            {detailDoc.line_discount_total > 0 && (
              <div className="flex justify-between">
                <span>Chiết khấu:</span>
                <span>-{formatVnd(detailDoc.line_discount_total)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs font-bold">
              <span>TỔNG CỘNG:</span>
              <span>{formatVnd(detailDoc.total_amount)}</span>
            </div>
            <div className="flex justify-between">
              <span>Đã thanh toán:</span>
              <span>{formatVnd(detailDoc.paid_amount)}</span>
            </div>
            {detailDoc.status === 'posted' && detailDoc.total_amount - detailDoc.paid_amount > 0 && (
              <div className="flex justify-between font-semibold">
                <span>Còn nợ:</span>
                <span>{formatVnd(detailDoc.total_amount - detailDoc.paid_amount)}</span>
              </div>
            )}
          </div>
          <p className="mt-3 text-center text-[10px]">{storeFooter}</p>
        </div>
      )}

      {/* Detail & Reprint Modal */}
      <div className="print:hidden">
        <Modal
          open={Boolean(detailDoc)}
          onClose={() => setDetailDoc(null)}
          title={detailDoc ? `Chi tiết đơn hàng ${detailDoc.doc_number}` : 'Chi tiết đơn'}
          size="lg"
        >
          {detailDoc && (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-md border border-border bg-surface-muted p-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-ink-muted">Khách hàng:</span>
                  <p className="font-medium text-ink">
                    {detailDoc.customer_id
                      ? ordersQuery.data?.custMap.get(detailDoc.customer_id)?.name ?? '—'
                      : 'Khách lẻ'}
                  </p>
                </div>
                <div>
                  <span className="text-ink-muted">Tổng thanh toán:</span>
                  <p className="font-mono font-semibold text-primary">{formatVnd(detailDoc.total_amount)}</p>
                </div>
                <div>
                  <span className="text-ink-muted">Đã thu / Trạng thái:</span>
                  <p className="font-mono font-medium text-ink">
                    {formatVnd(detailDoc.paid_amount)} ({detailDoc.status === 'reversed' ? 'Đã đảo' : detailDoc.payment_status === 'paid' ? 'Đủ' : 'Còn nợ'})
                  </p>
                </div>
              </div>

              {detailItemsQuery.isLoading ? (
                <LoadingState label="Đang tải chi tiết sản phẩm..." />
              ) : (
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-surface-muted text-ink-muted">
                      <tr>
                        <th className="px-3 py-2">Sản phẩm (Snapshot)</th>
                        <th className="px-3 py-2 text-right">SL</th>
                        <th className="px-3 py-2 text-right">Đơn giá</th>
                        <th className="px-3 py-2 text-right">Chiết khấu</th>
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
                          <td className="px-3 py-2 text-right font-mono">
                            {formatVnd(item.unit_price_snapshot ?? 0)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-ink-muted">
                            {item.discount_amount > 0 ? `-${formatVnd(item.discount_amount)}` : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">{formatVnd(item.line_total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setDetailDoc(null)}>
                  Đóng
                </Button>
                <Button variant="secondary" onClick={() => void handleCopyToPos(detailDoc)}>
                  <CopyPlus className="h-4 w-4" aria-hidden="true" />
                  Lập lại trên POS
                </Button>
                <Button onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  In lại hóa đơn 80mm
                </Button>
              </div>
            </div>
          )}
        </Modal>

        {/* Collect Debt Modal */}
        <Modal
          open={Boolean(payDoc)}
          onClose={() => setPayDoc(null)}
          title={payDoc ? `Thu công nợ đơn ${payDoc.doc_number}` : 'Thu công nợ'}
        >
          {payDoc && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                collectPaymentMutation.mutate();
              }}
            >
              <div className="rounded-md border border-border bg-surface-muted p-3 text-xs">
                Còn phải thu:{' '}
                <strong className="font-mono text-warning">
                  {formatVnd(Math.max(0, payDoc.total_amount - payDoc.paid_amount))}
                </strong>
              </div>
              <Input
                label="Số tiền thu (VND)"
                type="number"
                min={1}
                max={Math.max(0, payDoc.total_amount - payDoc.paid_amount)}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
              />
              <Select
                label="Phương thức"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                options={[
                  { value: 'cash', label: 'Tiền mặt' },
                  { value: 'bank_transfer', label: 'Chuyển khoản' },
                ]}
              />
              <Input label="Ghi chú" placeholder="Thu nợ khách..." value={payNote} onChange={(e) => setPayNote(e.target.value)} />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPayDoc(null)}>
                  Hủy
                </Button>
                <Button type="submit" isLoading={collectPaymentMutation.isPending}>
                  Xác nhận thu tiền
                </Button>
              </div>
            </form>
          )}
        </Modal>

        {/* Partial Customer Return Modal */}
        <Modal
          open={Boolean(returnDoc)}
          onClose={() => setReturnDoc(null)}
          title={returnDoc ? `Trả hàng một phần — Đơn ${returnDoc.doc_number}` : 'Trả hàng một phần'}
          description="Chỉ trả lại số lượng khách mang về, tự động cộng lại tồn kho và hoàn tiền / trừ công nợ."
          size="lg"
        >
          {returnDoc && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                partialReturnMutation.mutate();
              }}
            >
              <div className="max-h-60 overflow-y-auto rounded-md border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-surface-muted text-ink-muted">
                    <tr>
                      <th className="px-3 py-2">Sản phẩm</th>
                      <th className="px-3 py-2 text-right">Đã mua</th>
                      <th className="px-3 py-2 text-right">Đơn giá</th>
                      <th className="px-3 py-2 text-right">SL trả lại</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {returnItems.map((it) => (
                      <tr key={it.id}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-ink">{it.product_name_snapshot ?? '—'}</p>
                          <p className="font-mono text-[11px] text-ink-muted">
                            {it.sku_code_snapshot} · {it.unit_name_snapshot}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{formatQty(Number(it.entered_quantity))}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatVnd(it.unit_price_snapshot ?? 0)}</td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            max={Number(it.entered_quantity)}
                            step="any"
                            value={returnQtys[it.id] ?? '0'}
                            onChange={(e) => setReturnQtys((prev) => ({ ...prev, [it.id]: e.target.value }))}
                            className="h-8 w-20 rounded border border-border-strong bg-surface px-2 text-right font-mono text-xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="Phương thức hoàn tiền"
                  value={returnRefundMethod}
                  onChange={(e) => setReturnRefundMethod(e.target.value as 'cash' | 'bank_transfer' | 'debt_offset')}
                  options={[
                    { value: 'cash', label: 'Hoàn tiền mặt ngay' },
                    { value: 'bank_transfer', label: 'Hoàn chuyển khoản' },
                    ...(returnDoc.customer_id ? [{ value: 'debt_offset', label: 'Trừ vào công nợ khách' }] : []),
                  ]}
                />
                <Input
                  label="Lý do trả hàng"
                  required
                  placeholder="Khách mua dư 1 thùng, hàng móp..."
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setReturnDoc(null)}>
                  Hủy
                </Button>
                <Button type="submit" isLoading={partialReturnMutation.isPending}>
                  Xác nhận trả hàng &amp; Hoàn kho
                </Button>
              </div>
            </form>
          )}
        </Modal>

        {/* Reverse & Re-create Modal */}
        <Modal
          open={Boolean(reverseDoc)}
          onClose={() => setReverseDoc(null)}
          title={reverseDoc ? `Đảo đơn hàng ${reverseDoc.doc_number}` : 'Đảo đơn hàng'}
          description="Trả lại 100% tồn kho và hoàn lại thanh toán của đơn cũ (lưu vết bất biến)."
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              reverseMutation.mutate();
            }}
          >
            <Input
              label="Lý do đảo đơn"
              required
              placeholder="Nhập dư số lượng, khách đổi ý trả lại..."
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={reopenOnPos}
                onChange={(e) => setReopenOnPos(e.target.checked)}
                className="h-4 w-4 rounded border-border-strong"
              />
              Mở ngay các món của đơn này lên quầy POS để sửa lại số lượng đúng &amp; in lại
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReverseDoc(null)}>
                Hủy
              </Button>
              <Button type="submit" variant="danger" isLoading={reverseMutation.isPending}>
                {reopenOnPos ? 'Đảo đơn & Mở lại POS' : 'Xác nhận đảo đơn'}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </div>
  );
}
