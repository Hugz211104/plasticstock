import { useMemo } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownToLine, Boxes, ShoppingCart, TrendingUp } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { ROLE_LABELS } from '@/types/auth';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';

export function DashboardPage() {
  const { profile } = useAuth();
  const role = profile?.role ?? 'SALES';
  const canSeeSales = role === 'ADMIN' || role === 'SALES';
  const canSeeWarehouse = role === 'ADMIN' || role === 'WAREHOUSE';

  const dashboardQuery = useQuery({
    queryKey: [...queryKeys.dashboard, role],
    queryFn: async () => {
      const supabase = requireSupabase();
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);

      const [skusRes, balRes, unitsRes, docsRes] = await Promise.all([
        supabase.from('product_skus').select('id, sku_code, name, base_unit_id, min_stock_level').eq('is_active', true),
        supabase.from('inventory_balances').select('sku_id, quantity_on_hand, inventory_value'),
        supabase.from('units').select('id, name'),
        supabase
          .from('stock_documents')
          .select('id, doc_number, doc_type, status, total_amount, paid_amount, payment_status, created_at')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      if (skusRes.error) throw skusRes.error;
      if (balRes.error) throw balRes.error;
      if (unitsRes.error) throw unitsRes.error;
      if (docsRes.error) throw docsRes.error;

      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));
      const balMap = new Map(balRes.data.map((b) => [b.sku_id, b]));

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
        .slice(0, 8);

      const totalInventoryValue = balRes.data.reduce((sum, b) => sum + b.inventory_value, 0);
      const postedSales = docsRes.data.filter((d) => d.doc_type === 'sale' && d.status === 'posted');
      const monthRevenue = postedSales
        .filter((d) => new Date(d.created_at) >= monthStart)
        .reduce((sum, d) => sum + d.total_amount, 0);
      const totalReceivable = postedSales
        .filter((d) => d.payment_status === 'unpaid' || d.payment_status === 'partial')
        .reduce((sum, d) => sum + Math.max(0, d.total_amount - d.paid_amount), 0);

      return {
        skuCount: skusRes.data.length,
        totalInventoryValue,
        monthRevenue,
        totalReceivable,
        lowStockItems,
        recentDocs: docsRes.data.slice(0, 10),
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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">
            {ROLE_LABELS[role]} · Dữ liệu trực tiếp
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Xin chào, {profile?.full_name ?? 'Nhân viên'}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Tình hình kinh doanh và tồn kho thực tế của cửa hàng đồ nhựa dùng 1 lần Song Nguyên.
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

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {canSeeSales && (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Doanh thu tháng này</span>
              <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-primary">{formatVnd(data.monthRevenue)}</p>
          </Card>
        )}
        {canSeeSales && (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Công nợ phải thu</span>
              <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-warning">{formatVnd(data.totalReceivable)}</p>
          </Card>
        )}
        {canSeeWarehouse && (
          <Card padding="sm">
            <div className="flex items-center justify-between text-ink-muted">
              <span className="font-mono text-[11px] uppercase tracking-wider">Giá trị tồn kho (WAC)</span>
              <Boxes className="h-4 w-4 text-ink" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-ink">{formatVnd(data.totalInventoryValue)}</p>
          </Card>
        )}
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
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Low stock alerts */}
        <Card padding="sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Cảnh báo hàng sắp hết / Hết hàng</h2>
            <Link to="/inventory" className="text-xs font-medium text-primary hover:underline">
              Xem tất cả →
            </Link>
          </div>
          {data.lowStockItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              Tất cả mã hàng hiện đều trên mức tồn kho tối thiểu.
            </p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {data.lowStockItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-medium text-ink">{item.name}</p>
                    <p className="font-mono text-[11px] text-ink-muted">{item.sku_code}</p>
                  </div>
                  <Badge tone={item.qty <= 0 ? 'danger' : 'warning'}>
                    {formatQty(item.qty)} / {formatQty(item.min)} {item.unit_name}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Recent documents */}
        <Card padding="sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Chứng từ phát sinh gần nhất</h2>
          </div>
          {data.recentDocs.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              Chưa có giao dịch nào được ghi sổ trong hệ thống.
            </p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {data.recentDocs.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between py-2.5">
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
