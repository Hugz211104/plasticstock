import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
import { mapAppError } from '@/lib/errors';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatQty, formatVnd } from '@/utils/format';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { BRAND, slugifyFilename } from '@/lib/branding';

type PeriodFilter = '7d' | '30d' | 'month' | 'all';
type AnalysisTab = 'top_sales' | 'top_profit' | 'low_margin';

interface ProductReportRow {
  sku_code: string;
  product_name: string;
  base_qty_sold: number;
  revenue: number;
  cogs: number;
  gross_profit: number;
  margin_pct: number;
}

function toDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDayLabel(dayKey: string): string {
  const parts = dayKey.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dayKey;
}

export function ReportsPage() {
  const [period, setPeriod] = useState<PeriodFilter>('30d');
  const [analysisTab, setAnalysisTab] = useState<AnalysisTab>('top_sales');

  const reportsQuery = useQuery({
    queryKey: [...queryKeys.reports, period],
    queryFn: async () => {
      const supabase = requireSupabase();
      const now = new Date();
      let fromDate: Date | null = null;
      let prevFromDate: Date | null = null;

      if (period === '7d') {
        fromDate = new Date(now.getTime() - 7 * 86400_000);
        prevFromDate = new Date(now.getTime() - 14 * 86400_000);
      } else if (period === '30d') {
        fromDate = new Date(now.getTime() - 30 * 86400_000);
        prevFromDate = new Date(now.getTime() - 60 * 86400_000);
      } else if (period === 'month') {
        fromDate = new Date(now.getFullYear(), now.getMonth(), 1);
        prevFromDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      }

      let docsReq = supabase
        .from('stock_documents')
        .select('id, doc_number, total_amount, paid_amount, created_at')
        .eq('doc_type', 'sale')
        .eq('status', 'posted')
        .order('created_at', { ascending: true });
      if (prevFromDate) {
        docsReq = docsReq.gte('created_at', prevFromDate.toISOString());
      }

      const [docsRes, balRes] = await Promise.all([
        docsReq,
        supabase.from('inventory_balances').select('inventory_value'),
      ]);
      if (docsRes.error) throw docsRes.error;
      if (balRes.error) throw balRes.error;

      const currentDocs = fromDate
        ? docsRes.data.filter((d) => new Date(d.created_at) >= fromDate)
        : docsRes.data;
      const prevDocs =
        fromDate && prevFromDate
          ? docsRes.data.filter((d) => {
              const dt = new Date(d.created_at);
              return dt >= prevFromDate && dt < fromDate;
            })
          : [];

      const docIds = currentDocs.map((d) => d.id);
      const docDateMap = new Map(currentDocs.map((d) => [d.id, toDayKey(new Date(d.created_at))]));

      const items =
        docIds.length > 0
          ? await supabase
              .from('stock_document_items')
              .select('document_id, sku_code_snapshot, product_name_snapshot, base_quantity, line_total, cogs_total_snapshot')
              .in('document_id', docIds)
          : { data: [], error: null };

      if (items.error) throw items.error;

      const bySku = new Map<string, ProductReportRow>();
      const byDay = new Map<string, { label: string; revenue: number; profit: number }>();
      let totalRevenue = 0;
      let totalCogs = 0;

      for (const item of items.data ?? []) {
        const key = item.sku_code_snapshot ?? 'UNKNOWN';
        const rev = item.line_total;
        const cogs = item.cogs_total_snapshot ?? 0;
        const qty = Number(item.base_quantity ?? 0);
        totalRevenue += rev;
        totalCogs += cogs;

        const prev = bySku.get(key) ?? {
          sku_code: key,
          product_name: item.product_name_snapshot ?? '—',
          base_qty_sold: 0,
          revenue: 0,
          cogs: 0,
          gross_profit: 0,
          margin_pct: 0,
        };
        prev.base_qty_sold += qty;
        prev.revenue += rev;
        prev.cogs += cogs;
        prev.gross_profit = prev.revenue - prev.cogs;
        prev.margin_pct = prev.revenue > 0 ? (prev.gross_profit / prev.revenue) * 100 : 0;
        bySku.set(key, prev);

        const dayKey = docDateMap.get(item.document_id);
        if (dayKey) {
          const dayEntry = byDay.get(dayKey) ?? { label: formatDayLabel(dayKey), revenue: 0, profit: 0 };
          dayEntry.revenue += rev;
          dayEntry.profit += rev - cogs;
          byDay.set(dayKey, dayEntry);
        }
      }

      const prevRevenue = prevDocs.reduce((sum, d) => sum + d.total_amount, 0);
      const revenueGrowthPct =
        prevFromDate && prevRevenue > 0 ? ((totalRevenue - prevRevenue) / prevRevenue) * 100 : null;

      const productRows = Array.from(bySku.values()).sort((a, b) => b.revenue - a.revenue);
      const dailySeries = Array.from(byDay.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, val]) => val);
      const inventoryValue = balRes.data.reduce((s, b) => s + b.inventory_value, 0);

      return {
        orderCount: currentDocs.length,
        totalRevenue,
        prevRevenue,
        revenueGrowthPct,
        totalCogs,
        grossProfit: totalRevenue - totalCogs,
        marginPct: totalRevenue > 0 ? ((totalRevenue - totalCogs) / totalRevenue) * 100 : 0,
        inventoryValue,
        productRows,
        dailySeries,
      };
    },
  });

  const displayedRows = useMemo(() => {
    const rows = reportsQuery.data?.productRows ?? [];
    if (analysisTab === 'top_profit') {
      return [...rows].sort((a, b) => b.gross_profit - a.gross_profit).slice(0, 10);
    }
    if (analysisTab === 'low_margin') {
      return rows.filter((r) => r.revenue > 0 && r.margin_pct < 15).sort((a, b) => b.revenue - a.revenue);
    }
    return rows.slice(0, 10);
  }, [reportsQuery.data?.productRows, analysisTab]);

  const { storeName } = useStoreSettings();
  const exportCsv = () => {
    const rows = reportsQuery.data?.productRows ?? [];
    if (rows.length === 0) return;
    const header = ['Ma SKU', 'Ten san pham', 'SL ban (DV co ban)', 'Doanh thu (VND)', 'Gia von (VND)', 'Lai gop (VND)', 'Bien lai (%)'];
    const csvLines = [
      header.join(','),
      ...rows.map((r) =>
        [
          `"${r.sku_code}"`,
          `"${r.product_name.replace(/"/g, '""')}"`,
          r.base_qty_sold,
          r.revenue,
          r.cogs,
          r.gross_profit,
          r.margin_pct.toFixed(1),
        ].join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const prefix = slugifyFilename(storeName) || BRAND.filePrefix;
    a.download = `${prefix}-bao-cao-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns: Column<ProductReportRow>[] = useMemo(
    () => [
      {
        key: 'sku',
        header: 'Mã SKU',
        render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.sku_code}</span>,
      },
      {
        key: 'name',
        header: 'Sản phẩm',
        render: (r) => <span className="font-medium text-ink">{r.product_name}</span>,
      },
      {
        key: 'qty',
        header: 'SL bán (Cơ bản)',
        align: 'right',
        render: (r) => <span className="font-mono text-xs">{formatQty(r.base_qty_sold)}</span>,
      },
      {
        key: 'rev',
        header: 'Doanh thu',
        align: 'right',
        render: (r) => <span className="font-mono text-xs font-semibold text-ink">{formatVnd(r.revenue)}</span>,
      },
      {
        key: 'cogs',
        header: 'Giá vốn (Snapshot)',
        align: 'right',
        render: (r) => <span className="font-mono text-xs text-ink-muted">{formatVnd(r.cogs)}</span>,
      },
      {
        key: 'profit',
        header: 'Lợi nhuận gộp / Biên lãi',
        align: 'right',
        render: (r) => (
          <div className="flex items-center justify-end gap-1.5 font-mono text-xs font-semibold">
            <span className={r.gross_profit >= 0 ? 'text-primary' : 'text-danger'}>{formatVnd(r.gross_profit)}</span>
            <Badge tone={r.margin_pct < 15 ? 'warning' : 'success'}>{r.margin_pct.toFixed(1)}%</Badge>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Quản trị tài chính</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Báo cáo Doanh thu &amp; Lãi lỗ</h1>
          <p className="mt-1 text-sm text-ink-muted">
            So sánh kỳ trước, biểu đồ doanh thu/lãi theo ngày và phân tích hiệu quả từng mã SKU.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border-strong bg-surface p-0.5 text-xs">
            {(
              [
                ['7d', '7 ngày'],
                ['30d', '30 ngày'],
                ['month', 'Tháng này'],
                ['all', 'Tất cả'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                className={`rounded px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                  period === key ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            disabled={(reportsQuery.data?.productRows.length ?? 0) === 0}
            onClick={exportCsv}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Xuất Excel (CSV)
          </Button>
        </div>
      </div>

      {reportsQuery.isLoading ? (
        <LoadingState label="Đang tổng hợp báo cáo..." />
      ) : reportsQuery.isError ? (
        <ErrorState
          message={mapAppError(reportsQuery.error).userMessage}
          onRetry={() => void reportsQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card padding="sm">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Doanh thu thuần</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-ink">
                {formatVnd(reportsQuery.data!.totalRevenue)}
              </p>
              <div className="mt-1 flex items-center gap-2 text-xs text-ink-muted">
                <span>{reportsQuery.data!.orderCount} đơn</span>
                {reportsQuery.data!.revenueGrowthPct != null && (
                  <Badge tone={reportsQuery.data!.revenueGrowthPct >= 0 ? 'success' : 'danger'}>
                    {reportsQuery.data!.revenueGrowthPct >= 0 ? '+' : ''}
                    {reportsQuery.data!.revenueGrowthPct.toFixed(1)}% vs kỳ trước
                  </Badge>
                )}
              </div>
            </Card>
            <Card padding="sm">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Giá vốn hàng bán</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-ink">
                {formatVnd(reportsQuery.data!.totalCogs)}
              </p>
              {period !== 'all' && (
                <p className="mt-1 text-[11px] text-ink-muted">
                  DT kỳ trước: {formatVnd(reportsQuery.data!.prevRevenue)}
                </p>
              )}
            </Card>
            <Card padding="sm">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Lợi nhuận gộp</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-primary">
                {formatVnd(reportsQuery.data!.grossProfit)}
              </p>
              <p className="mt-1 font-mono text-xs text-ink-muted">
                Biên lãi gộp: {reportsQuery.data!.marginPct.toFixed(1)}%
              </p>
            </Card>
            <Card padding="sm">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Giá trị tồn kho hiện tại</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-ink">
                {formatVnd(reportsQuery.data!.inventoryValue)}
              </p>
            </Card>
          </div>

          {/* Daily Revenue & Gross Profit Chart */}
          {reportsQuery.data!.dailySeries.length > 0 && (
            <Card padding="sm">
              <h2 className="mb-3 text-sm font-semibold text-ink">Biểu đồ Doanh thu &amp; Lợi nhuận gộp theo ngày</h2>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reportsQuery.data!.dailySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#d8ded8" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#4b5b50' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#4b5b50' }}
                      tickFormatter={(v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}tr` : `${Math.round(v / 1000)}k`)}
                      width={46}
                    />
                    <Tooltip
                      formatter={(val) => formatVnd(Number(val ?? 0))}
                      contentStyle={{ fontSize: '12px', borderRadius: '6px', borderColor: '#d8ded8' }}
                    />
                    <Bar dataKey="revenue" name="Doanh thu" fill="#0f7a3e" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="profit" name="Lợi nhuận gộp" fill="#f5b700" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          {/* SKU Analytics Tabs */}
          <Card padding="none">
            <div className="flex flex-wrap gap-1 border-b border-border px-4 pt-3">
              {[
                { id: 'top_sales' as const, label: 'Top 10 bán chạy' },
                { id: 'top_profit' as const, label: 'Top 10 lợi nhuận cao' },
                { id: 'low_margin' as const, label: 'Cảnh báo biên lãi thấp (< 15%)' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAnalysisTab(t.id)}
                  className={`border-b-2 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    analysisTab === t.id ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="p-4">
              <DataTable
                columns={columns}
                rows={displayedRows}
                rowKey={(r) => r.sku_code}
                emptyTitle={
                  analysisTab === 'low_margin'
                    ? 'Không có sản phẩm nào biên lãi dưới 15%'
                    : 'Chưa có dữ liệu bán hàng trong kỳ'
                }
                emptyDescription={
                  analysisTab === 'low_margin'
                    ? 'Tất cả sản phẩm bán ra trong kỳ đều có biên lợi nhuận từ 15% trở lên.'
                    : 'Hoàn tất đơn bán hàng tại quầy POS để xem thống kê doanh thu và lợi nhuận.'
                }
              />
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
