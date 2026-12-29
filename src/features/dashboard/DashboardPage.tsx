import { useMemo } from 'react';
import { Link } from 'react-router';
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
import { AlertTriangle, ArrowDownToLine, Boxes, ShoppingCart, TrendingUp, Wallet } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { ROLE_LABELS } from '@/types/auth';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';

function formatShortDay(date: Date): string {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

function toDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function DashboardPage() {
  const { profile } = useAuth();
  const { storeName } = useStoreSettings();
  const role = profile?.role ?? 'SALES';
  const canSeeSales = role === 'ADMIN' || role === 'SALES';
  const canSeeWarehouse = role === 'ADMIN' || role === 'WAREHOUSE';

  const dashboardQuery = useQuery({
    queryKey: [...queryKeys.dashboard, role],
    queryFn: async () => {
      const supabase = requireSupabase();
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const sevenDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);

      const [skusRes, productsRes, categoriesRes, balRes, unitsRes, docsRes] = await Promise.all([
        supabase
          .from('product_skus')
          .select('id, product_id, sku_code, name, base_unit_id, min_stock_level')
          .eq('is_active', true),
        supabase.from('products').select('id, category_id'),
        supabase.from('categories').select('id, name'),
        supabase.from('inventory_balances').select('sku_id, quantity_on_hand, inventory_value'),
        supabase.from('units').select('id, name'),
        supabase
          .from('stock_documents')
          .select('id, doc_number, doc_type, status, total_amount, paid_amount, payment_status, created_at')
          .order('created_at', { ascending: false })
          .limit(250),
      ]);

      if (skusRes.error) throw skusRes.error;
      if (productsRes.error) throw productsRes.error;
      if (categoriesRes.error) throw categoriesRes.error;
      if (balRes.error) throw balRes.error;
      if (unitsRes.error) throw unitsRes.error;
      if (docsRes.error) throw docsRes.error;

      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));
      const balMap = new Map(balRes.data.map((b) => [b.sku_id, b]));
      const prodCatMap = new Map(productsRes.data.map((p) => [p.id, p.category_id]));
      const catNameMap = new Map(categoriesRes.data.map((c) => [c.id, c.name]));

      const lowStockItems = skusRes.data
        .map((s) => {
          const bal = balMap.get(s.id);
          const qty = bal ? Number(bal.quantity_on_hand) : 0;
          return {
            id: s.id,
            sku_code: s.sku_code,
            name: s.name,
            unit_name: unitMap.get(s.base_unit_id) ?? '—',
            qty,
            min: Number(s.min_stock_level),
          };
        })
        .filter((item) => item.qty <= item.min)
        .sort((a, b) => a.qty - b.qty)
        .slice(0, 6);

      const catTotals = new Map<string, { name: string; value: number; skus: number }>();
      for (const s of skusRes.data) {
        const catId = prodCatMap.get(s.product_id);
        const catName = (catId ? catNameMap.get(catId) : null) ?? 'Chưa phân loại';
        const val = balMap.get(s.id)?.inventory_value ?? 0;
        const entry = catTotals.get(catName) ?? { name: catName, value: 0, skus: 0 };
        entry.value += val;
        entry.skus += 1;
        catTotals.set(catName, entry);
      }
      const stockByCategory = Array.from(catTotals.values())
        .sort((a, b) => b.value - a.value)
        .slice(0, 6);

      const totalInventoryValue = balRes.data.reduce((sum, b) => sum + b.inventory_value, 0);
      const postedSales = docsRes.data.filter((d) => d.doc_type === 'sale' && d.status === 'posted');

      const monthSales = postedSales.filter((d) => new Date(d.created_at) >= monthStart);
      const monthRevenue = monthSales.reduce((sum, d) => sum + d.total_amount, 0);
      const monthCollected = monthSales.reduce((sum, d) => sum + d.paid_amount, 0);
      const totalReceivable = postedSales
        .filter((d) => d.payment_status === 'unpaid' || d.payment_status === 'partial')
        .reduce((sum, d) => sum + Math.max(0, d.total_amount - d.paid_amount), 0);

      const dayBuckets = new Map<string, { label: string; revenue: number; collected: number }>();
      for (let i = 0; i < 7; i++) {
        const d = new Date(sevenDaysAgo.getFullYear(), sevenDaysAgo.getMonth(), sevenDaysAgo.getDate() + i);
        dayBuckets.set(toDayKey(d), { label: formatShortDay(d), revenue: 0, collected: 0 });
      }
      for (const sale of postedSales) {
        const key = toDayKey(new Date(sale.created_at));
        const bucket = dayBuckets.get(key);
        if (bucket) {
          bucket.revenue += sale.total_amount;
          bucket.collected += sale.paid_amount;
        }
      }

      return {
        skuCount: skusRes.data.length,
        totalInventoryValue,
        monthRevenue,
        monthCollected,
        totalReceivable,
        lowStockItems,
        stockByCategory,
        revenue7d: Array.from(dayBuckets.values()),
        recentDocs: docsRes.data.slice(0, 8),
      };
    },
  });

  const docTypeLabel = useMemo<Record<string, string>>(
    () => ({
      sale: 'Bán hàng',
      receive: 'Nhập kho',
      issue: 'Xuất kho',
      adjust: 'Điều chỉnh',
      reversal: 'Đảo phiếu',
    }),
    [],
  );

  if (dashboardQuery.isLoading) {
    return <LoadingState label="Đang tổng hợp số liệu vận hành..." />;
  }
  if (dashboardQuery.isError) {
    return (
      <ErrorState
        message={mapAppError(dashboardQuery.error).userMessage}
        onRetry={() => void dashboardQuery.refetch()}
      />
    );
  }

  const data = dashboardQuery.data!;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">
            {ROLE_LABELS[role]} · Dữ liệu trực tiếp
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Xin chào, {profile?.full_name ?? 'Nhân viên'}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Tình hình kinh doanh và tồn kho thực tế của {storeName}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canSeeSales && (
            <Link to="/pos">
              <Button>
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                Mở quầy POS
              </Button>
            </Link>
          )}
          {canSeeWarehouse && (
            <Link to="/receipts">
              <Button variant="outline">
                <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                Lập phiếu nhập
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Distinct Financial & Stock KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {canSeeSales && (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Doanh thu tháng này</span>
              <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-primary">{formatVnd(data.monthRevenue)}</p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Tổng giá trị đơn đã ghi sổ</p>
          </Card>
        )}
        {canSeeSales && (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Tiền thực thu tháng này</span>
              <Wallet className="h-4 w-4 text-success" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-ink">{formatVnd(data.monthCollected)}</p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Tiền mặt &amp; chuyển khoản đã nhận</p>
          </Card>
        )}
        {canSeeSales && (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Công nợ phải thu</span>
              <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-warning">{formatVnd(data.totalReceivable)}</p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Đơn chưa trả đủ (cộng dồn)</p>
          </Card>
        )}
        {canSeeWarehouse ? (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Giá trị tồn kho (WAC)</span>
              <Boxes className="h-4 w-4 text-ink" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-ink">{formatVnd(data.totalInventoryValue)}</p>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              {data.skuCount} mã SKU · {data.lowStockItems.length} sắp hết
            </p>
          </Card>
        ) : (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Mã SKU / Sắp hết</span>
              <Boxes className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-ink">
              {data.skuCount}{' '}
              <span className="text-sm font-medium text-warning">({data.lowStockItems.length} sắp hết)</span>
            </p>
          </Card>
        )}
      </div>

      {/* Charts row: 7-day Revenue vs Collected + Stock Breakdown by Category */}
      <div className="grid gap-5 lg:grid-cols-12">
        {canSeeSales && (
          <Card padding="sm" className={canSeeWarehouse ? 'lg:col-span-7' : 'lg:col-span-12'}>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink">Doanh thu &amp; Thực thu 7 ngày gần nhất</h2>
                <p className="text-xs text-ink-muted">Phân biệt doanh thu ghi sổ và tiền thực thu từng ngày</p>
              </div>
              <Link to="/orders" className="text-xs font-medium text-primary hover:underline">
                Lịch sử đơn →
              </Link>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.revenue7d} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                  <Bar dataKey="collected" name="Thực thu" fill="#65b887" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        )}

        {canSeeWarehouse && (
          <Card padding="sm" className={canSeeSales ? 'lg:col-span-5' : 'lg:col-span-12'}>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink">Cơ cấu giá trị tồn kho theo danh mục</h2>
                <p className="text-xs text-ink-muted">Phân bổ vốn hàng theo nhóm sản phẩm nhựa</p>
              </div>
              <Link to="/inventory" className="text-xs font-medium text-primary hover:underline">
                Tồn kho →
              </Link>
            </div>
            {data.stockByCategory.length === 0 ? (
              <p className="py-12 text-center text-xs text-ink-muted">Chưa có dữ liệu tồn kho theo danh mục.</p>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.stockByCategory}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#d8ded8" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: '#4b5b50' }}
                      tickFormatter={(v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}tr` : `${Math.round(v / 1000)}k`)}
                    />
                    <YAxis type="category" dataKey="name" width={105} tick={{ fontSize: 11, fill: '#0f1a13' }} />
                    <Tooltip
                      formatter={(val) => formatVnd(Number(val ?? 0))}
                      contentStyle={{ fontSize: '12px', borderRadius: '6px', borderColor: '#d8ded8' }}
                    />
                    <Bar dataKey="value" name="Giá trị tồn" fill="#0a361d" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        )}
      </div>

      {/* Bottom row: Compact Low-Stock Alert (5 cols) + Recent Documents (7 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card padding="sm" className="lg:col-span-5">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Cảnh báo sắp hết ({data.lowStockItems.length})</h2>
            <Link to="/inventory" className="text-xs font-medium text-primary hover:underline">
              Xem kho →
            </Link>
          </div>
          {data.lowStockItems.length === 0 ? (
            <p className="rounded-md bg-primary-soft/50 px-3 py-4 text-center text-xs font-medium text-primary">
              Tất cả mã hàng hiện đều trên mức tồn kho tối thiểu.
            </p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {data.lowStockItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{item.name}</p>
                    <p className="font-mono text-[10px] text-ink-muted">{item.sku_code}</p>
                  </div>
                  <Badge tone={item.qty <= 0 ? 'danger' : 'warning'}>
                    {formatQty(item.qty)} / {formatQty(item.min)}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="sm" className="lg:col-span-7">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Chứng từ phát sinh gần nhất</h2>
          </div>
          {data.recentDocs.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              Chưa có giao dịch nào được ghi sổ trong hệ thống.
            </p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {data.recentDocs.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-ink">{doc.doc_number}</span>
                      <Badge tone="neutral">{docTypeLabel[doc.doc_type] ?? doc.doc_type}</Badge>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-muted">{formatDateTime(doc.created_at)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-semibold text-ink">{formatVnd(doc.total_amount)}</p>
                    <p className="text-[11px] text-ink-muted">
                      {doc.status === 'posted' ? 'Đã ghi sổ' : doc.status === 'reversed' ? 'Đã đảo' : doc.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
