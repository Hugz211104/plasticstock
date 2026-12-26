import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { CheckCircle2, ClipboardCheck, History, Scale, Search } from 'lucide-react';
import { createAndPostStockDocument, queryKeys, requireSupabase } from '@/lib/api';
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

interface InventoryRow {
  sku_id: string;
  sku_code: string;
  name: string;
  base_unit_id: string;
  base_unit_name: string;
  min_stock_level: number;
  quantity_on_hand: number;
  average_unit_cost: number;
  inventory_value: number;
  updated_at: string | null;
}

interface LedgerRow {
  id: number;
  sku_code: string;
  sku_name: string;
  movement_type: string;
  entered_quantity: number;
  unit_name: string;
  quantity_delta: number;
  balance_after: number;
  unit_cost_snapshot: number;
  value_delta: number;
  created_at: string;
}

const MOVEMENT_LABELS: Record<string, { label: string; tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral' }> = {
  receive: { label: 'Nhập kho', tone: 'success' },
  sale: { label: 'Bán hàng', tone: 'info' },
  issue: { label: 'Xuất kho', tone: 'warning' },
  adjust: { label: 'Điều chỉnh', tone: 'neutral' },
  reversal: { label: 'Đảo phiếu', tone: 'danger' },
  sale_return: { label: 'Khách trả hàng', tone: 'success' },
  supplier_return: { label: 'Trả hàng NCC', tone: 'warning' },
};

const adjustSchema = z.object({
  sku_id: z.string().min(1, 'Vui lòng chọn mã hàng'),
  delta: z.coerce.number().refine((v) => v !== 0, 'Số lượng điều chỉnh phải khác 0'),
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do điều chỉnh (tối thiểu 3 ký tự)'),
  unit_cost: z.coerce.number().min(0).optional(),
});

export function InventoryPage() {
  const { user, profile } = useAuth();
  const canManageWarehouse = profile?.role === 'ADMIN' || profile?.role === 'WAREHOUSE';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<'balances' | 'ledger'>('balances');
  const [search, setSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [historySku, setHistorySku] = useState<InventoryRow | null>(null);

  // Adjust form state
  const [adjMode, setAdjMode] = useState<'count' | 'delta'>('count');
  const [adjSkuId, setAdjSkuId] = useState('');
  const [adjCounted, setAdjCounted] = useState('');
  const [adjDelta, setAdjDelta] = useState('');
  const [adjCost, setAdjCost] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjError, setAdjError] = useState<string | null>(null);

  const balancesQuery = useQuery({
    queryKey: queryKeys.inventoryBalances,
    queryFn: async () => {
      const supabase = requireSupabase();
      const [skusRes, unitsRes, balRes] = await Promise.all([
        supabase.from('product_skus').select('*').eq('is_active', true).order('sku_code', { ascending: true }),
        supabase.from('units').select('id, name'),
        supabase.from('inventory_balances').select('*'),
      ]);
      if (skusRes.error) throw skusRes.error;
      if (unitsRes.error) throw unitsRes.error;
      if (balRes.error) throw balRes.error;

      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));
      const balMap = new Map(balRes.data.map((b) => [b.sku_id, b]));

      return skusRes.data.map<InventoryRow>((sku) => {
        const bal = balMap.get(sku.id);
        return {
          sku_id: sku.id,
          sku_code: sku.sku_code,
          name: sku.name,
          base_unit_id: sku.base_unit_id,
          base_unit_name: unitMap.get(sku.base_unit_id) ?? '—',
          min_stock_level: Number(sku.min_stock_level),
          quantity_on_hand: bal ? Number(bal.quantity_on_hand) : 0,
          average_unit_cost: bal ? Number(bal.average_unit_cost) : 0,
          inventory_value: bal ? bal.inventory_value : 0,
          updated_at: bal?.updated_at ?? null,
        };
      });
    },
  });

  const ledgerQuery = useQuery({
    queryKey: queryKeys.inventoryLedger,
    enabled: canManageWarehouse && tab === 'ledger',
    queryFn: async () => {
      const supabase = requireSupabase();
      const [ledRes, skusRes, unitsRes] = await Promise.all([
        supabase.from('inventory_ledger').select('*').order('id', { ascending: false }).limit(200),
        supabase.from('product_skus').select('id, sku_code, name'),
        supabase.from('units').select('id, name'),
      ]);
      if (ledRes.error) throw ledRes.error;
      if (skusRes.error) throw skusRes.error;
      if (unitsRes.error) throw unitsRes.error;

      const skuMap = new Map(skusRes.data.map((s) => [s.id, s]));
      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));

      return ledRes.data.map<LedgerRow>((row) => {
        const sku = skuMap.get(row.sku_id);
        return {
          id: row.id,
          sku_code: sku?.sku_code ?? '—',
          sku_name: sku?.name ?? '—',
          movement_type: row.movement_type,
          entered_quantity: Number(row.entered_quantity),
          unit_name: unitMap.get(row.entered_unit_id) ?? '—',
          quantity_delta: Number(row.quantity_delta),
          balance_after: Number(row.balance_after),
          unit_cost_snapshot: Number(row.unit_cost_snapshot),
          value_delta: row.value_delta,
          created_at: row.created_at,
        };
      });
    },
  });

  const skuHistoryQuery = useQuery({
    queryKey: ['sku-ledger-history', historySku?.sku_id],
    enabled: Boolean(historySku && canManageWarehouse),
    queryFn: async () => {
      if (!historySku) return [];
      const supabase = requireSupabase();
      const { data: ledRows, error } = await supabase
        .from('inventory_ledger')
        .select('*')
        .eq('sku_id', historySku.sku_id)
        .order('id', { ascending: false })
        .limit(100);
      if (error) throw error;

      const docIds = Array.from(new Set(ledRows.map((l) => l.document_id)));
      const docsRes =
        docIds.length > 0
          ? await supabase.from('stock_documents').select('id, doc_number, reason, note').in('id', docIds)
          : { data: [], error: null };
      if (docsRes.error) throw docsRes.error;

      const docMap = new Map((docsRes.data ?? []).map((d) => [d.id, d]));
      return ledRows.map((row) => {
        const doc = docMap.get(row.document_id);
        return {
          id: row.id,
          movement_type: row.movement_type,
          quantity_delta: Number(row.quantity_delta),
          balance_after: Number(row.balance_after),
          value_delta: row.value_delta,
          doc_number: doc?.doc_number ?? '—',
          reason: doc?.reason || doc?.note || '—',
          created_at: row.created_at,
        };
      });
    },
  });

  const adjustMutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('Phiên đăng nhập không hợp lệ.');
      const sku = balancesQuery.data?.find((s) => s.sku_id === adjSkuId);
      if (!sku) throw new Error('Vui lòng chọn mã hàng.');

      const computedDelta =
        adjMode === 'count'
          ? Number((Number(adjCounted) - sku.quantity_on_hand).toFixed(3))
          : Number(adjDelta);

      if (adjMode === 'count' && (adjCounted.trim() === '' || Number(adjCounted) < 0)) {
        throw new Error('Vui lòng nhập số tồn thực tế hợp lệ (≥ 0).');
      }

      const parsed = adjustSchema.safeParse({
        sku_id: adjSkuId,
        delta: computedDelta,
        reason: adjReason,
        unit_cost: adjCost ? Number(adjCost) : undefined,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Thông tin điều chỉnh không hợp lệ.');
      }

      await createAndPostStockDocument({
        doc_type: 'adjust',
        reason: parsed.data.reason,
        created_by: user.id,
        lines: [
          {
            sku_id: sku.sku_id,
            unit_id: sku.base_unit_id,
            entered_quantity: parsed.data.delta,
            unit_cost_snapshot: parsed.data.unit_cost ?? null,
          },
        ],
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryLedger });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success('Đã ghi sổ phiếu điều chỉnh tồn kho.');
      setAdjustOpen(false);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      setAdjError(msg);
      toast.error(msg);
    },
  });

  const reconcileMutation = useMutation({
    mutationFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.rpc('reconcile_inventory');
      if (error) throw error;
      return data;
    },
    onSuccess: (rows) => {
      if (!rows || rows.length === 0) {
        toast.success('Đối soát hoàn tất: Tồn kho và Sổ kho khớp 100%, không có sai lệch.');
      } else {
        toast.error(`Phát hiện ${rows.length} mã hàng lệch giữa Tồn kho và Sổ kho. Cần kiểm tra ngay.`);
      }
    },
    onError: (err) => toast.error(mapAppError(err).userMessage),
  });

  const filteredBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = balancesQuery.data ?? [];
    return list.filter((row) => {
      if (onlyLowStock && row.quantity_on_hand > row.min_stock_level) return false;
      if (!q) return true;
      return row.sku_code.toLowerCase().includes(q) || row.name.toLowerCase().includes(q);
    });
  }, [balancesQuery.data, search, onlyLowStock]);

  const totalInventoryValue = useMemo(
    () => (balancesQuery.data ?? []).reduce((sum, r) => sum + r.inventory_value, 0),
    [balancesQuery.data],
  );

  const lowStockCount = useMemo(
    () => (balancesQuery.data ?? []).filter((r) => r.quantity_on_hand <= r.min_stock_level).length,
    [balancesQuery.data],
  );

  const selectedAdjSku = balancesQuery.data?.find((s) => s.sku_id === adjSkuId);
  const previewCountDelta =
    adjMode === 'count' && selectedAdjSku && adjCounted.trim() !== '' && Number.isFinite(Number(adjCounted))
      ? Number((Number(adjCounted) - selectedAdjSku.quantity_on_hand).toFixed(3))
      : null;

  const openQuickCount = (sku?: InventoryRow) => {
    const target = sku ?? balancesQuery.data?.[0];
    setAdjMode('count');
    setAdjSkuId(target?.sku_id ?? '');
    setAdjCounted(target ? String(target.quantity_on_hand) : '');
    setAdjDelta('');
    setAdjCost('');
    setAdjReason('Kiểm kê thực tế tại kho');
    setAdjError(null);
    setAdjustOpen(true);
  };

  const balanceColumns: Column<InventoryRow>[] = [
    {
      key: 'sku',
      header: 'Mã SKU',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.sku_code}</span>,
    },
    {
      key: 'name',
      header: 'Tên hàng hóa',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="text-xs text-ink-muted">ĐV cơ bản: {r.base_unit_name}</p>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Tồn hiện tại',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-ink">
          {formatQty(r.quantity_on_hand)} {r.base_unit_name}
        </span>
      ),
    },
    {
      key: 'min',
      header: 'Mức cảnh báo',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-ink-muted">
          {formatQty(r.min_stock_level)}
        </span>
      ),
    },
    ...(canManageWarehouse
      ? ([
          {
            key: 'wac',
            header: 'Giá vốn BQ (WAC)',
            align: 'right',
            render: (r: InventoryRow) => (
              <span className="font-mono text-xs text-ink">{formatVnd(Math.round(r.average_unit_cost))}</span>
            ),
          },
          {
            key: 'value',
            header: 'Giá trị tồn',
            align: 'right',
            render: (r: InventoryRow) => (
              <span className="font-mono text-xs font-semibold text-ink">{formatVnd(r.inventory_value)}</span>
            ),
          },
        ] as Column<InventoryRow>[])
      : []),
    {
      key: 'status',
      header: 'Trạng thái',
      render: (r) =>
        r.quantity_on_hand <= 0 ? (
          <Badge tone="danger">Hết hàng</Badge>
        ) : r.quantity_on_hand <= r.min_stock_level ? (
          <Badge tone="warning">Sắp hết</Badge>
        ) : (
          <Badge tone="success">Đủ hàng</Badge>
        ),
    },
    ...(canManageWarehouse
      ? ([
          {
            key: 'quick_count',
            header: 'Kiểm kho',
            align: 'right',
            render: (r: InventoryRow) => (
              <div className="flex justify-end gap-1">
                <Button size="sm" variant="ghost" onClick={() => setHistorySku(r)} title="Xem lịch sử nhập/xuất của mã này">
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  Thẻ kho
                </Button>
                <Button size="sm" variant="outline" onClick={() => openQuickCount(r)}>
                  <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                  Kiểm nhanh
                </Button>
              </div>
            ),
          },
        ] as Column<InventoryRow>[])
      : []),
  ];

  const ledgerColumns: Column<LedgerRow>[] = [
    {
      key: 'time',
      header: 'Thời gian',
      render: (r) => <span className="font-mono text-xs text-ink-muted">{formatDateTime(r.created_at)}</span>,
    },
    {
      key: 'type',
      header: 'Nghiệp vụ',
      render: (r) => {
        const meta = MOVEMENT_LABELS[r.movement_type] ?? { label: r.movement_type, tone: 'neutral' as const };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      key: 'sku',
      header: 'Mã hàng',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-ink">{r.sku_code}</p>
          <p className="text-xs text-ink-muted">{r.sku_name}</p>
        </div>
      ),
    },
    {
      key: 'delta',
      header: 'Biến động (ĐV cơ bản)',
      align: 'right',
      render: (r) => (
        <span className={`font-mono text-xs font-semibold ${r.quantity_delta > 0 ? 'text-success' : 'text-danger'}`}>
          {r.quantity_delta > 0 ? '+' : ''}
          {formatQty(r.quantity_delta)}
        </span>
      ),
    },
    {
      key: 'after',
      header: 'Tồn sau GD',
      align: 'right',
      render: (r) => <span className="font-mono text-xs text-ink">{formatQty(r.balance_after)}</span>,
    },
    {
      key: 'val',
      header: 'Biến động giá trị',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-ink-muted">
          {r.value_delta > 0 ? '+' : ''}
          {formatVnd(r.value_delta)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Nghiệp vụ kho</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Tồn kho & Thẻ kho</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Theo dõi tồn kho thực tế theo đơn vị cơ bản, cảnh báo sắp hết và lịch sử sổ kho bất biến.
          </p>
        </div>
        {canManageWarehouse && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              isLoading={reconcileMutation.isPending}
              onClick={() => reconcileMutation.mutate()}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Đối soát sổ kho
            </Button>
            <Button onClick={() => openQuickCount()}>
              <Scale className="h-4 w-4" aria-hidden="true" />
              Kiểm kê / Điều chỉnh
            </Button>
          </div>
        )}
      </div>

      {/* Summary strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Tổng mã đang theo dõi</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink">{balancesQuery.data?.length ?? 0}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Cảnh báo sắp hết / Hết</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-warning">{lowStockCount}</p>
        </Card>
        {canManageWarehouse && (
          <Card padding="sm">
            <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Tổng giá trị tồn kho (WAC)</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-primary">{formatVnd(totalInventoryValue)}</p>
          </Card>
        )}
      </div>

      {/* Tabs */}
      {canManageWarehouse && (
        <div className="flex gap-1 border-b border-border">
          <button
            type="button"
            onClick={() => setTab('balances')}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
              tab === 'balances' ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            Tồn kho hiện tại
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
              tab === 'ledger' ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            Sổ kho chi tiết (200 GD gần nhất)
          </button>
        </div>
      )}

      {tab === 'balances' ? (
        <Card padding="none">
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative max-w-sm flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo mã SKU hoặc tên hàng..."
                className="h-10 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={onlyLowStock}
                onChange={(e) => setOnlyLowStock(e.target.checked)}
                className="h-4 w-4 rounded border-border-strong"
              />
              Chỉ hiện hàng sắp hết / hết hàng
            </label>
          </div>
          <div className="p-4">
            {balancesQuery.isLoading ? (
              <LoadingState label="Đang tải tồn kho..." />
            ) : balancesQuery.isError ? (
              <ErrorState
                message={mapAppError(balancesQuery.error).userMessage}
                onRetry={() => void balancesQuery.refetch()}
              />
            ) : (
              <DataTable
                columns={balanceColumns}
                rows={filteredBalances}
                rowKey={(r) => r.sku_id}
                emptyTitle="Không có dữ liệu tồn kho"
                emptyDescription="Tạo sản phẩm và lập phiếu nhập kho để bắt đầu theo dõi tồn."
              />
            )}
          </div>
        </Card>
      ) : (
        <Card padding="sm">
          {ledgerQuery.isLoading ? (
            <LoadingState label="Đang tải sổ kho..." />
          ) : ledgerQuery.isError ? (
            <ErrorState
              message={mapAppError(ledgerQuery.error).userMessage}
              onRetry={() => void ledgerQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={ledgerColumns}
              rows={ledgerQuery.data ?? []}
              rowKey={(r) => String(r.id)}
              emptyTitle="Chưa có biến động kho nào"
              emptyDescription="Mọi giao dịch nhập, xuất, bán, kiểm kê và đảo phiếu sẽ được ghi bất biến tại đây."
            />
          )}
        </Card>
      )}

      {/* Per-SKU Immutable Stock Card / History Modal */}
      <Modal
        open={Boolean(historySku)}
        onClose={() => setHistorySku(null)}
        title={historySku ? `Thẻ kho chi tiết — ${historySku.sku_code}` : 'Thẻ kho'}
        description={
          historySku
            ? `${historySku.name} · Tồn hiện tại: ${formatQty(historySku.quantity_on_hand)} ${historySku.base_unit_name} (Lịch sử bất biến, không ghi đè).`
            : undefined
        }
        size="xl"
      >
        {skuHistoryQuery.isLoading ? (
          <LoadingState label="Đang tải lịch sử nhập/xuất của mã hàng..." />
        ) : (skuHistoryQuery.data?.length ?? 0) === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">Chưa có biến động kho nào cho mã hàng này.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface-muted text-ink-muted">
                <tr>
                  <th className="px-3 py-2">Thời gian</th>
                  <th className="px-3 py-2">Chứng từ</th>
                  <th className="px-3 py-2">Loại</th>
                  <th className="px-3 py-2 text-right">Biến động</th>
                  <th className="px-3 py-2 text-right">Tồn sau GD</th>
                  <th className="px-3 py-2">Nguyên nhân / Lý do</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(skuHistoryQuery.data ?? []).map((row) => {
                  const meta = MOVEMENT_LABELS[row.movement_type] ?? { label: row.movement_type, tone: 'neutral' as const };
                  return (
                    <tr key={row.id}>
                      <td className="px-3 py-2 font-mono text-ink-muted">{formatDateTime(row.created_at)}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-ink">{row.doc_number}</td>
                      <td className="px-3 py-2">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono font-semibold ${
                          row.quantity_delta > 0 ? 'text-success' : 'text-danger'
                        }`}
                      >
                        {row.quantity_delta > 0 ? '+' : ''}
                        {formatQty(row.quantity_delta)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{formatQty(row.balance_after)}</td>
                      <td className="px-3 py-2 text-ink-muted">{row.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      {/* Adjustment / Mobile Physical Count Modal */}
      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Kiểm kê / Điều chỉnh tồn kho"
        description="Gõ số lượng thực tế đếm được trên kệ — hệ thống tự tính chênh lệch và ghi sổ kho."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setAdjError(null);
            adjustMutation.mutate();
          }}
        >
          {adjError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {adjError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAdjMode('count')}
              className={`min-h-10 rounded-md border text-xs font-semibold cursor-pointer ${
                adjMode === 'count' ? 'border-primary bg-primary-soft text-primary' : 'border-border-strong bg-surface text-ink'
              }`}
            >
              Đếm tồn thực tế
            </button>
            <button
              type="button"
              onClick={() => setAdjMode('delta')}
              className={`min-h-10 rounded-md border text-xs font-semibold cursor-pointer ${
                adjMode === 'delta' ? 'border-primary bg-primary-soft text-primary' : 'border-border-strong bg-surface text-ink'
              }`}
            >
              Nhập chênh lệch (+/-)
            </button>
          </div>

          <Select
            label="Mã hàng (SKU)"
            required
            value={adjSkuId}
            onChange={(e) => {
              setAdjSkuId(e.target.value);
              const next = balancesQuery.data?.find((s) => s.sku_id === e.target.value);
              if (next) setAdjCounted(String(next.quantity_on_hand));
            }}
            options={(balancesQuery.data ?? []).map((s) => ({
              value: s.sku_id,
              label: `${s.sku_code} — ${s.name} (Sổ: ${formatQty(s.quantity_on_hand)} ${s.base_unit_name})`,
            }))}
          />

          {selectedAdjSku && (
            <div className="flex items-center justify-between rounded-md border border-border bg-surface-muted px-3.5 py-2.5 text-xs">
              <span className="text-ink-muted">Tồn trên máy hiện tại:</span>
              <span className="font-mono font-semibold text-ink">
                {formatQty(selectedAdjSku.quantity_on_hand)} {selectedAdjSku.base_unit_name}
              </span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {adjMode === 'count' ? (
              <div className="space-y-1.5">
                <Input
                  label={`Tồn thực tế đếm được (${selectedAdjSku?.base_unit_name ?? 'ĐV cơ bản'})`}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min={0}
                  required
                  value={adjCounted}
                  onChange={(e) => setAdjCounted(e.target.value)}
                />
                {previewCountDelta != null && (
                  <p
                    className={`font-mono text-xs font-semibold ${
                      previewCountDelta === 0
                        ? 'text-ink-muted'
                        : previewCountDelta > 0
                          ? 'text-primary'
                          : 'text-danger'
                    }`}
                  >
                    Chênh lệch: {previewCountDelta > 0 ? '+' : ''}
                    {formatQty(previewCountDelta)} {selectedAdjSku?.base_unit_name}
                  </p>
                )}
              </div>
            ) : (
              <Input
                label={`Số lượng chênh lệch (${selectedAdjSku?.base_unit_name ?? 'ĐV cơ bản'})`}
                type="number"
                inputMode="decimal"
                step="any"
                required
                placeholder="Ví dụ: 10 hoặc -2"
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
              />
            )}
            <Input
              label="Đơn giá vốn (VND)"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="Bắt buộc nếu tăng khi tồn = 0"
              hint="Bỏ trống để giữ nguyên giá vốn bình quân hiện tại."
              value={adjCost}
              onChange={(e) => setAdjCost(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Input
              label="Lý do điều chỉnh"
              required
              placeholder="Kiểm kê thực tế tại kho, vỡ hỏng..."
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
            />
            <div className="flex flex-wrap gap-1.5">
              {['Kiểm kê thực tế tại kho', 'Hàng vỡ / hỏng', 'Nhập sót / thừa lô hàng'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAdjReason(preset)}
                  className="rounded border border-border-strong bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-primary cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setAdjustOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={adjustMutation.isPending}>
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              Ghi sổ kiểm kho
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
