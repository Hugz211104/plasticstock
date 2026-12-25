import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
import { mapAppError } from '@/lib/errors';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatQty, formatVnd } from '@/utils/format';

type PeriodFilter = '7d' | '30d' | 'month' | 'all';

interface ProductReportRow {
  sku_code: string;
  product_name: string;
  base_qty_sold: number;
  revenue: number;
  cogs: number;
  gross_profit: number;
  margin_pct: number;
}

export function ReportsPage() {
  const [period, setPeriod] = useState<PeriodFilter>('30d');

  const reportsQuery = useQuery({
    queryKey: [...queryKeys.reports, period],
    queryFn: async () => {
      const supabase = requireSupabase();
      const now = new Date();
      let fromIso: string | null = null;
      if (period === '7d') {
        fromIso = new Date(now.getTime() - 7 * 86400_000).toISOString();
      } else if (period === '30d') {
        fromIso = new Date(now.getTime() - 30 * 86400_000).toISOString();
      } else if (period === 'month') {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        fromIso = start.toISOString();
      }

      let docsReq = supabase
        .from('stock_documents')
        .select('id, doc_number, total_amount, paid_amount, created_at')
        .eq('doc_type', 'sale')
        .eq('status', 'posted');
      if (fromIso) {
        docsReq = docsReq.gte('created_at', fromIso);
      }

      const [docsRes, balRes] = await Promise.all([
        docsReq,
        supabase.from('inventory_balances').select('inventory_value'),
      ]);
      if (docsRes.error) throw docsRes.error;
      if (balRes.error) throw balRes.error;

      const docIds = docsRes.data.map((d) => d.id);
      const items =
        docIds.length > 0
          ? (
              await supabase
                .from('stock_document_items')
                .select('sku_code_snapshot, product_name_snapshot, base_quantity, line_total, cogs_total_snapshot')
                .in('document_id', docIds)
            )
          : { data: [], error: null };

      if (items.error) throw items.error;

      const bySku = new Map<string, ProductReportRow>();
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
      }

      const productRows = Array.from(bySku.values()).sort((a, b) => b.revenue - a.revenue);
      const inventoryValue = balRes.data.reduce((s, b) => s + b.inventory_value, 0);

      return {
        orderCount: docsRes.data.length,
        totalRevenue,
        totalCogs,
        grossProfit: totalRevenue - totalCogs,
        marginPct: totalRevenue > 0 ? ((totalRevenue - totalCogs) / totalRevenue) * 100 : 0,
        inventoryValue,
        productRows,
      };
    },
  });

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
    a.download = `plastistock-bao-cao-${period}.csv`;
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
        header: 'Lợi nhuận gộp',
        align: 'right',
        render: (r) => (
          <span className={`font-mono text-xs font-semibold ${r.gross_profit >= 0 ? 'text-primary' : 'text-danger'}`}>
            {formatVnd(r.gross_profit)} ({r.margin_pct.toFixed(1)}%)
          </span>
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
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Báo cáo Doanh thu & Lãi lỗ</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Tính toán dựa trên snapshot giá bán và giá vốn bình quân (WAC) tại thời điểm ghi sổ đơn hàng.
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
            Xuất CSV (Excel)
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
              <p className="mt-0.5 text-xs text-ink-muted">{reportsQuery.data!.orderCount} đơn đã ghi sổ</p>
            </Card>
            <Card padding="sm">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Giá vốn hàng bán</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-ink">
                {formatVnd(reportsQuery.data!.totalCogs)}
              </p>
            </Card>
            <Card padding="sm">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Lợi nhuận gộp</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-primary">
                {formatVnd(reportsQuery.data!.grossProfit)}
              </p>
              <p className="mt-0.5 font-mono text-xs text-ink-muted">
                Biên lãi: {reportsQuery.data!.marginPct.toFixed(1)}%
              </p>
            </Card>
            <Card padding="sm">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Giá trị tồn kho hiện tại</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-ink">
                {formatVnd(reportsQuery.data!.inventoryValue)}
              </p>
            </Card>
          </div>

          <Card padding="sm">
            <h2 className="mb-3 text-sm font-semibold text-ink">Hiệu quả bán hàng theo từng mã SKU</h2>
            <DataTable
              columns={columns}
              rows={reportsQuery.data!.productRows}
              rowKey={(r) => r.sku_code}
              emptyTitle="Chưa có dữ liệu bán hàng trong kỳ"
              emptyDescription="Hoàn tất đơn bán hàng tại quầy POS để xem thống kê doanh thu và lợi nhuận."
            />
          </Card>
        </>
      )}
    </div>
  );
}
