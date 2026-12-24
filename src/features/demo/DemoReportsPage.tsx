import { useMemo } from 'react';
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
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';
import { useDemo } from '@/features/demo/useDemo';
import { formatQty, formatVnd } from '@/utils/format';

interface ProductSaleStat {
  sku: string;
  name: string;
  baseQtySold: number;
  revenue: number;
  cogs: number;
  profit: number;
}

interface CategoryStat {
  category: string;
  skuCount: number;
  totalQty: number;
  totalValue: number;
}

export function DemoReportsPage() {
  const { state } = useDemo();

  const summary = useMemo(() => {
    const sales = state.transactions.filter((t) => t.docType === 'sale');
    const revenue = sales.reduce((sum, t) => sum + t.totalAmount, 0);
    const cogs = sales.reduce((sum, t) => sum + t.cogsTotal, 0);
    const profit = revenue - cogs;
    const inventoryValue = state.products.reduce((sum, p) => sum + p.inventoryValue, 0);
    return { revenue, cogs, profit, margin: revenue > 0 ? (profit / revenue) * 100 : 0, inventoryValue };
  }, [state]);

  const productSales = useMemo<ProductSaleStat[]>(() => {
    const map = new Map<string, ProductSaleStat>();
    for (const tx of state.transactions) {
      if (tx.docType !== 'sale') continue;
      for (const item of tx.items) {
        const cur = map.get(item.skuCodeSnapshot) ?? {
          sku: item.skuCodeSnapshot,
          name: item.productNameSnapshot,
          baseQtySold: 0,
          revenue: 0,
          cogs: 0,
          profit: 0,
        };
        cur.baseQtySold += item.baseQty;
        cur.revenue += item.lineTotal;
        cur.cogs += item.cogsTotalSnapshot;
        cur.profit = cur.revenue - cur.cogs;
        map.set(item.skuCodeSnapshot, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [state.transactions]);

  const categoryStats = useMemo<CategoryStat[]>(() => {
    const map = new Map<string, CategoryStat>();
    for (const p of state.products) {
      const cur = map.get(p.category) ?? { category: p.category, skuCount: 0, totalQty: 0, totalValue: 0 };
      cur.skuCount += 1;
      cur.totalQty += p.stockQty;
      cur.totalValue += p.inventoryValue;
      map.set(p.category, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalValue - a.totalValue);
  }, [state.products]);

  const salesCols: readonly DataTableColumn<ProductSaleStat>[] = [
    {
      key: 'sku',
      header: 'Sản phẩm',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="font-mono text-xs text-ink-muted">{r.sku}</p>
        </div>
      ),
    },
    { key: 'qty', header: 'Đã bán (Cái)', align: 'right', render: (r) => formatQty(r.baseQtySold) },
    { key: 'rev', header: 'Doanh thu', align: 'right', render: (r) => formatVnd(r.revenue) },
    { key: 'cogs', header: 'Giá vốn (snapshot)', align: 'right', render: (r) => formatVnd(r.cogs) },
    { key: 'profit', header: 'Lợi nhuận gộp', align: 'right', render: (r) => <span className="font-semibold text-success">{formatVnd(r.profit)}</span> },
  ];

  const catCols: readonly DataTableColumn<CategoryStat>[] = [
    { key: 'cat', header: 'Danh mục', render: (r) => <span className="font-medium">{r.category}</span> },
    { key: 'skus', header: 'Số SKU', align: 'right', render: (r) => r.skuCount },
    { key: 'qty', header: 'Tổng tồn (Cái)', align: 'right', render: (r) => formatQty(r.totalQty) },
    { key: 'val', header: 'Giá trị tồn (WAC)', align: 'right', render: (r) => <span className="font-semibold">{formatVnd(r.totalValue)}</span> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Báo cáo kinh doanh (DEMO)</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Lợi nhuận gộp được tính từ giá vốn snapshot cố định trên từng hóa đơn bán hàng.
        </p>
      </div>

      <section className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x">
        <div className="p-5 sm:border-b xl:border-b-0 sm:border-border">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Doanh thu (DEMO)</p>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-ink">{formatVnd(summary.revenue)}</p>
        </div>
        <div className="p-5 sm:border-b sm:border-l xl:border-b-0 xl:border-l-0 sm:border-border">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Giá vốn (COGS)</p>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-ink">{formatVnd(summary.cogs)}</p>
        </div>
        <div className="p-5">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Lợi nhuận gộp</p>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-primary">{formatVnd(summary.profit)}</p>
          <p className="mt-1 text-xs text-ink-muted">Biên gộp: {summary.margin.toFixed(1)}%</p>
        </div>
        <div className="p-5 sm:border-l xl:border-l-0 sm:border-border">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Giá trị tồn (WAC)</p>
          <p className="mt-2.5 text-2xl font-semibold tabular-nums text-ink">{formatVnd(summary.inventoryValue)}</p>
        </div>
      </section>

      <Card>
        <CardHeader title="Giá trị tồn kho theo danh mục (DEMO)" description="Đơn vị: VND" />
        <CardContent>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
              <BarChart data={categoryStats}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${Math.round(v / 1_000_000)}tr`} />
                <Tooltip formatter={(value) => formatVnd(Number(value ?? 0))} />
                <Bar dataKey="totalValue" name="Giá trị tồn (VND)" fill="#1f6b3a" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Báo cáo bán hàng theo sản phẩm</h2>
        <DataTable columns={salesCols} data={productSales} getRowKey={(r) => r.sku} caption="Bán hàng theo sản phẩm demo" />
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Thống kê tồn kho theo danh mục</h2>
        <DataTable columns={catCols} data={categoryStats} getRowKey={(r) => r.category} caption="Tồn kho theo danh mục demo" />
      </section>
    </div>
  );
}
