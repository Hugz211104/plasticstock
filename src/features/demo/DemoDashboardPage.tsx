import { useMemo } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  DollarSign,
  Package,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';
import { useDemo } from '@/features/demo/useDemo';
import type { DemoTransaction } from '@/features/demo/types';

const DOC_TYPE_META: Record<DemoTransaction['docType'], { label: string; tone: 'primary' | 'success' | 'warning' | 'info' }> = {
  sale: { label: 'Bán hàng', tone: 'success' },
  receive: { label: 'Nhập kho', tone: 'info' },
  issue: { label: 'Xuất kho', tone: 'warning' },
  adjust: { label: 'Điều chỉnh', tone: 'primary' },
};

export function DemoDashboardPage() {
  const { state, activeAccount } = useDemo();
  const isAdmin = state.activeRole === 'ADMIN';
  const isSales = state.activeRole === 'SALES';
  const isWarehouse = state.activeRole === 'WAREHOUSE';

  const visibleTransactions = useMemo(() => {
    if (isSales) return state.transactions.filter((t) => t.docType === 'sale');
    if (isWarehouse) return state.transactions.filter((t) => t.docType !== 'sale');
    return state.transactions;
  }, [state.transactions, isSales, isWarehouse]);

  const stats = useMemo(() => {
    const revenue = state.transactions
      .filter((t) => t.docType === 'sale')
      .reduce((sum, t) => sum + t.totalAmount, 0);
    const inventoryValue = state.products.reduce((sum, p) => sum + p.inventoryValue, 0);
    const lowStock = state.products.filter((p) => p.stockQty <= p.minStockLevel);
    return { revenue, inventoryValue, productCount: state.products.length, lowStock };
  }, [state]);

  const dailyData = useMemo(() => {
    const map = new Map<string, { dateLabel: string; revenue: number; receive: number }>();
    for (const tx of state.transactions) {
      const label = new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        timeZone: 'Asia/Ho_Chi_Minh',
      }).format(new Date(tx.createdAt));
      const existing = map.get(label) ?? { dateLabel: label, revenue: 0, receive: 0 };
      if (tx.docType === 'sale') existing.revenue += tx.totalAmount;
      if (tx.docType === 'receive') existing.receive += tx.totalAmount;
      map.set(label, existing);
    }
    return Array.from(map.values()).reverse();
  }, [state.transactions]);

  const txColumns: readonly DataTableColumn<DemoTransaction>[] = [
    { key: 'docNumber', header: 'Số chứng từ', render: (r) => <span className="font-mono text-xs font-semibold">{r.docNumber}</span> },
    {
      key: 'docType',
      header: 'Loại',
      render: (r) => {
        const meta = DOC_TYPE_META[r.docType];
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    { key: 'items', header: 'Số dòng', align: 'right', render: (r) => r.items.length },
    { key: 'total', header: 'Giá trị', align: 'right', render: (r) => <span className="font-semibold">{formatVnd(r.totalAmount)}</span> },
    { key: 'time', header: 'Thời gian', align: 'right', render: (r) => <span className="text-xs text-ink-muted">{formatDateTime(r.createdAt)}</span> },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
            {activeAccount.label} · 50 SKU
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Tổng quan (DEMO)</h1>
          <p className="mt-1 text-sm text-ink-muted">{activeAccount.shortDesc}</p>
        </div>
        <Link
          to={isWarehouse ? '/demo/inventory' : '/demo/pos'}
          className="inline-flex min-h-10 items-center gap-2 rounded-md border border-primary bg-primary px-4 text-sm font-medium text-white hover:bg-primary-hover transition-colors"
        >
          {isWarehouse ? 'Mở màn hình Nhập / Xuất kho' : 'Mở màn hình bán hàng'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <section className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x">
        <div className="p-5 sm:border-b xl:border-b-0 sm:border-border">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              {isWarehouse ? 'Phiếu kho' : 'Doanh thu'}
            </p>
            <DollarSign className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-ink">
            {isWarehouse ? `${visibleTransactions.length} phiếu` : formatVnd(stats.revenue)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {isWarehouse ? 'Doanh thu ẩn với NV Kho' : 'Tổng từ hóa đơn mẫu'}
          </p>
        </div>

        <div className="p-5 sm:border-b sm:border-l xl:border-b-0 xl:border-l-0 sm:border-border">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              {isSales ? 'Hóa đơn đã bán' : 'Giá trị tồn (WAC)'}
            </p>
            <Boxes className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-ink">
            {isSales ? `${visibleTransactions.length} đơn` : formatVnd(stats.inventoryValue)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {isSales ? 'Giá vốn ẩn với NV Bán hàng' : 'Giá vốn bình quân'}
          </p>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Mã sản phẩm</p>
            <Package className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-ink">{stats.productCount}</p>
          <p className="mt-1 text-xs text-ink-muted">7 nhóm sản phẩm nhựa</p>
        </div>

        <div className="p-5 sm:border-l xl:border-l-0 sm:border-border">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Sắp hết hàng</p>
            <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-warning">{stats.lowStock.length}</p>
          <p className="mt-1 text-xs text-ink-muted">SKU ≤ ngưỡng tối thiểu</p>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Doanh thu & Nhập kho theo ngày (DEMO)" description="Đơn vị: VND — múi giờ Asia/Ho_Chi_Minh" />
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
                <BarChart data={dailyData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="dateLabel" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${Math.round(v / 1000)}k`} />
                  <Tooltip formatter={(value) => formatVnd(Number(value ?? 0))} />
                  {!isWarehouse && <Bar dataKey="revenue" name="Bán hàng" fill="#1f6b3a" radius={[2, 2, 0, 0]} />}
                  {(isAdmin || isWarehouse) && <Bar dataKey="receive" name="Nhập kho" fill="#525252" radius={[2, 2, 0, 0]} />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Sắp hết hàng" description="Ưu tiên nhập thêm thùng" />
          <CardContent className="space-y-2.5 max-h-72 overflow-y-auto">
            {stats.lowStock.slice(0, 8).map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">{p.name}</p>
                  <p className="font-mono text-[11px] text-ink-muted">{p.skuCode}</p>
                </div>
                <Badge tone={p.stockQty === 0 ? 'danger' : 'warning'}>
                  {formatQty(p.stockQty)} / {formatQty(p.minStockLevel)}
                </Badge>
              </div>
            ))}
            {stats.lowStock.length === 0 && (
              <p className="py-4 text-center text-xs text-ink-muted">Không có mã hàng dưới ngưỡng cảnh báo.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Giao dịch gần đây (DEMO)</h2>
        <DataTable
          columns={txColumns}
          data={visibleTransactions.slice(0, 8)}
          getRowKey={(r) => r.id}
          caption="Giao dịch demo gần đây"
        />
      </section>
    </div>
  );
}
