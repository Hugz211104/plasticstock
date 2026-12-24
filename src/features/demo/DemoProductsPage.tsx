import { useMemo, useState } from 'react';
import { Check, Pencil, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';
import { DEMO_CATEGORIES } from '@/features/demo/seedData';
import { formatPackagingBreakdown } from '@/features/demo/demoMath';
import { useDemo } from '@/features/demo/useDemo';
import { formatQty, formatVnd } from '@/utils/format';
import type { DemoProduct } from '@/features/demo/types';

export function DemoProductsPage() {
  const { state, updateProductUnit } = useDemo();
  const canEditConversion = state.activeRole === 'ADMIN' || state.activeRole === 'WAREHOUSE';
  const canEditPrice = state.activeRole === 'ADMIN';
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('ALL');
  const [editing, setEditing] = useState<{
    productId: string;
    cartonFactor: string;
    packFactor: string;
    cartonPrice: string;
    packPrice: string;
    itemPrice: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((p) => {
      const matchCat = category === 'ALL' || p.category === category;
      const matchQuery = !q || p.name.toLowerCase().includes(q) || p.skuCode.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [state.products, search, category]);

  const startEdit = (product: DemoProduct) => {
    setFeedback(null);
    setEditing({
      productId: product.id,
      cartonFactor: String(product.units.thung.factorToBase),
      packFactor: String(product.units.goi.factorToBase),
      cartonPrice: String(product.units.thung.sellingPrice),
      packPrice: String(product.units.goi.sellingPrice),
      itemPrice: String(product.units.cai.sellingPrice),
    });
  };

  const saveEdit = () => {
    if (!editing) return;
    const cf = Number(editing.cartonFactor);
    const pf = Number(editing.packFactor);
    const cp = Number(editing.cartonPrice);
    const pp = Number(editing.packPrice);
    const ip = Number(editing.itemPrice);

    const r1 = updateProductUnit(editing.productId, 'thung', {
      factorToBase: cf,
      ...(canEditPrice ? { sellingPrice: cp } : {}),
    });
    if (!r1.ok) {
      setFeedback(r1.error);
      return;
    }
    const r2 = updateProductUnit(editing.productId, 'goi', {
      factorToBase: pf,
      ...(canEditPrice ? { sellingPrice: pp } : {}),
    });
    if (!r2.ok) {
      setFeedback(r2.error);
      return;
    }
    if (canEditPrice) {
      const r3 = updateProductUnit(editing.productId, 'cai', { sellingPrice: ip });
      if (!r3.ok) {
        setFeedback(r3.error);
        return;
      }
    }

    setFeedback(
      canEditPrice
        ? 'Đã cập nhật quy đổi & giá bán độc lập (hóa đơn cũ giữ nguyên snapshot).'
        : 'Đã cập nhật hệ số quy đổi đóng gói (chỉ Admin được phép sửa giá bán).',
    );
    setEditing(null);
  };

  const columns: readonly DataTableColumn<DemoProduct>[] = [
    {
      key: 'sku',
      header: 'SKU & Tên sản phẩm',
      render: (p) => (
        <div className="min-w-48">
          <p className="font-medium text-ink">{p.name}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs text-ink-muted">{p.skuCode}</span>
            <Badge tone="neutral">{p.category}</Badge>
          </div>
        </div>
      ),
    },
    {
      key: 'conversion',
      header: 'Quy đổi (theo SP)',
      render: (p) => (
        <div className="text-xs text-ink-muted space-y-0.5">
          <p>1 thùng = <strong className="text-ink">{p.units.thung.factorToBase}</strong> cái</p>
          <p>1 gói = <strong className="text-ink">{p.units.goi.factorToBase}</strong> cái</p>
        </div>
      ),
    },
    {
      key: 'prices',
      header: 'Giá bán độc lập (Thùng / Gói / Cái)',
      align: 'right',
      render: (p) => (
        <div className="text-xs space-y-0.5 tabular-nums">
          <p>Thùng: <strong className="text-ink">{formatVnd(p.units.thung.sellingPrice)}</strong></p>
          <p>Gói: <strong className="text-ink">{formatVnd(p.units.goi.sellingPrice)}</strong></p>
          <p>Cái: <strong className="text-ink">{formatVnd(p.units.cai.sellingPrice)}</strong></p>
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Tồn kho (Cái)',
      align: 'right',
      render: (p) => (
        <div>
          <p className="font-semibold text-ink">{formatQty(p.stockQty)}</p>
          <p className="text-[11px] text-ink-muted">{formatPackagingBreakdown(p)}</p>
          {p.stockQty <= p.minStockLevel && (
            <Badge tone={p.stockQty === 0 ? 'danger' : 'warning'} className="mt-1">
              {p.stockQty === 0 ? 'Hết hàng' : 'Sắp hết'}
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Thao tác',
      align: 'center',
      render: (p) =>
        canEditConversion ? (
          <Button variant="outline" size="sm" onClick={() => startEdit(p)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            {canEditPrice ? 'Giá/QĐ' : 'Sửa QĐ'}
          </Button>
        ) : (
          <Badge tone="neutral">Chỉ xem</Badge>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Danh mục sản phẩm (50 SKU DEMO)</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Mỗi sản phẩm có hệ số quy đổi và giá bán Thùng / Gói / Cái cấu hình độc lập.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên sản phẩm hoặc mã SKU..."
              className="block w-full min-h-10 rounded-lg border border-border bg-surface pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <select
            aria-label="Lọc theo danh mục"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-h-10 rounded-lg border border-border bg-surface px-3 text-sm focus:border-primary focus:outline-none"
          >
            <option value="ALL">Tất cả danh mục ({state.products.length})</option>
            {DEMO_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </CardContent>
      </Card>

      {feedback && (
        <div role="status" className="rounded-lg border border-primary/25 bg-primary-soft/50 px-4 py-2.5 text-xs font-medium text-primary">
          {feedback}
        </div>
      )}

      {editing && (
        <Card className="border-primary/40">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">
                Chỉnh sửa quy đổi & giá bán độc lập:{' '}
                <span className="text-primary">
                  {state.products.find((p) => p.id === editing.productId)?.name}
                </span>
              </h2>
              <button
                type="button"
                aria-label="Đóng khung chỉnh sửa"
                onClick={() => setEditing(null)}
                className="rounded p-1 text-ink-muted hover:bg-surface-muted"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="text-xs font-medium text-ink-muted">
                1 Thùng = ? Cái
                <input
                  type="number"
                  min={1}
                  value={editing.cartonFactor}
                  onChange={(e) => setEditing({ ...editing, cartonFactor: e.target.value })}
                  className="mt-1 block w-full min-h-10 rounded-lg border border-border px-3 text-sm text-ink"
                />
              </label>
              <label className="text-xs font-medium text-ink-muted">
                1 Gói = ? Cái
                <input
                  type="number"
                  min={1}
                  value={editing.packFactor}
                  onChange={(e) => setEditing({ ...editing, packFactor: e.target.value })}
                  className="mt-1 block w-full min-h-10 rounded-lg border border-border px-3 text-sm text-ink"
                />
              </label>
              <label className="text-xs font-medium text-ink-muted">
                Giá Thùng (VND) {!canEditPrice && '(Chỉ Admin)'}
                <input
                  type="number"
                  min={0}
                  disabled={!canEditPrice}
                  value={editing.cartonPrice}
                  onChange={(e) => setEditing({ ...editing, cartonPrice: e.target.value })}
                  className="mt-1 block w-full min-h-10 rounded-md border border-border px-3 text-sm text-ink disabled:bg-surface-muted disabled:text-ink-muted"
                />
              </label>
              <label className="text-xs font-medium text-ink-muted">
                Giá Gói (VND) {!canEditPrice && '(Chỉ Admin)'}
                <input
                  type="number"
                  min={0}
                  disabled={!canEditPrice}
                  value={editing.packPrice}
                  onChange={(e) => setEditing({ ...editing, packPrice: e.target.value })}
                  className="mt-1 block w-full min-h-10 rounded-md border border-border px-3 text-sm text-ink disabled:bg-surface-muted disabled:text-ink-muted"
                />
              </label>
              <label className="text-xs font-medium text-ink-muted">
                Giá Cái (VND) {!canEditPrice && '(Chỉ Admin)'}
                <input
                  type="number"
                  min={0}
                  disabled={!canEditPrice}
                  value={editing.itemPrice}
                  onChange={(e) => setEditing({ ...editing, itemPrice: e.target.value })}
                  className="mt-1 block w-full min-h-10 rounded-md border border-border px-3 text-sm text-ink disabled:bg-surface-muted disabled:text-ink-muted"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(null)}>Hủy</Button>
              <Button size="sm" onClick={saveEdit}>
                <Check className="h-4 w-4" aria-hidden="true" />
                Lưu cấu hình
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <DataTable
        columns={columns}
        data={filtered}
        getRowKey={(p) => p.id}
        caption="Danh sách 50 sản phẩm nhựa demo"
        emptyTitle="Không tìm thấy sản phẩm phù hợp"
        emptyDescription="Thử đổi từ khóa tìm kiếm hoặc chọn danh mục khác."
      />
    </div>
  );
}
