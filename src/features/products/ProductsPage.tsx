import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Plus, Search, SlidersHorizontal } from 'lucide-react';
import { requireSupabase, queryKeys } from '@/lib/api';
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
import { formatQty, formatVnd } from '@/utils/format';
import type { Database } from '@/types/database.types';

type UnitRow = Database['public']['Tables']['units']['Row'];
type CategoryRow = Database['public']['Tables']['categories']['Row'];
type ConversionRow = Database['public']['Tables']['sku_unit_conversions']['Row'];

interface SkuCatalogItem {
  id: string;
  product_id: string;
  sku_code: string;
  name: string;
  category_id: string | null;
  category_name: string;
  base_unit_id: string;
  base_unit_name: string;
  allow_fractional: boolean;
  min_stock_level: number;
  is_active: boolean;
  quantity_on_hand: number;
  conversions: (ConversionRow & { unit_name: string; unit_code: string })[];
}

const createSkuSchema = z.object({
  sku_code: z.string().trim().min(1, 'Vui lòng nhập mã SKU').max(40),
  name: z.string().trim().min(1, 'Vui lòng nhập tên sản phẩm').max(150),
  category_id: z.string().optional(),
  base_unit_id: z.string().min(1, 'Vui lòng chọn đơn vị cơ bản'),
  min_stock_level: z.coerce.number().min(0, 'Mức tồn tối thiểu không âm'),
  base_selling_price: z.coerce.number().int('Giá bán phải là số nguyên VND').min(0),
});

const conversionSchema = z.object({
  unit_id: z.string().min(1, 'Vui lòng chọn đơn vị'),
  factor_to_base: z.coerce.number().positive('Hệ số quy đổi phải lớn hơn 0'),
  selling_price: z.coerce.number().int('Giá bán phải là số nguyên VND').min(0).nullable(),
  is_purchase_unit: z.boolean(),
  is_sales_unit: z.boolean(),
});

export function ProductsPage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('active');
  const [createOpen, setCreateOpen] = useState(false);
  const [convSku, setConvSku] = useState<SkuCatalogItem | null>(null);

  // Create SKU form state
  const [skuCode, setSkuCode] = useState('');
  const [productName, setProductName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [minStock, setMinStock] = useState('10');
  const [basePrice, setBasePrice] = useState('0');
  const [enableBulkUnit, setEnableBulkUnit] = useState(true);
  const [bulkUnitId, setBulkUnitId] = useState('');
  const [bulkFactor, setBulkFactor] = useState('100');
  const [bulkPrice, setBulkPrice] = useState('0');
  const [allowFractional, setAllowFractional] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Conversion form state
  const [convUnitId, setConvUnitId] = useState('');
  const [convFactor, setConvFactor] = useState('1');
  const [convPrice, setConvPrice] = useState('0');
  const [convWholesalePrice, setConvWholesalePrice] = useState('');
  const [convCafePrice, setConvCafePrice] = useState('');
  const [convIsPurchase, setConvIsPurchase] = useState(true);
  const [convIsSales, setConvIsSales] = useState(true);
  const [convError, setConvError] = useState<string | null>(null);

  const catalogQuery = useQuery({
    queryKey: queryKeys.skus,
    queryFn: async () => {
      const supabase = requireSupabase();
      const [skusRes, productsRes, categoriesRes, unitsRes, convsRes, balRes] = await Promise.all([
        supabase.from('product_skus').select('*').order('sku_code', { ascending: true }),
        supabase.from('products').select('*'),
        supabase.from('categories').select('*').order('name', { ascending: true }),
        supabase.from('units').select('*').order('code', { ascending: true }),
        supabase.from('sku_unit_conversions').select('*'),
        supabase.from('inventory_balances').select('sku_id, quantity_on_hand'),
      ]);

      if (skusRes.error) throw skusRes.error;
      if (productsRes.error) throw productsRes.error;
      if (categoriesRes.error) throw categoriesRes.error;
      if (unitsRes.error) throw unitsRes.error;
      if (convsRes.error) throw convsRes.error;
      if (balRes.error) throw balRes.error;

      const productMap = new Map(productsRes.data.map((p) => [p.id, p]));
      const categoryMap = new Map(categoriesRes.data.map((c) => [c.id, c]));
      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u]));
      const balMap = new Map(balRes.data.map((b) => [b.sku_id, Number(b.quantity_on_hand)]));

      const items: SkuCatalogItem[] = skusRes.data.map((sku) => {
        const prod = productMap.get(sku.product_id);
        const cat = prod?.category_id ? categoryMap.get(prod.category_id) : undefined;
        const baseUnit = unitMap.get(sku.base_unit_id);
        const conversions = convsRes.data
          .filter((c) => c.sku_id === sku.id && c.is_active)
          .map((c) => {
            const u = unitMap.get(c.unit_id);
            return {
              ...c,
              unit_name: u?.name ?? '—',
              unit_code: u?.code ?? '—',
            };
          })
          .sort((a, b) => Number(a.factor_to_base) - Number(b.factor_to_base));

        return {
          id: sku.id,
          product_id: sku.product_id,
          sku_code: sku.sku_code,
          name: sku.name,
          category_id: prod?.category_id ?? null,
          category_name: cat?.name ?? 'Chưa phân loại',
          base_unit_id: sku.base_unit_id,
          base_unit_name: baseUnit?.name ?? '—',
          allow_fractional: sku.allow_fractional,
          min_stock_level: Number(sku.min_stock_level),
          is_active: sku.is_active,
          quantity_on_hand: balMap.get(sku.id) ?? 0,
          conversions,
        };
      });

      return {
        items,
        categories: categoriesRes.data as CategoryRow[],
        units: unitsRes.data as UnitRow[],
      };
    },
  });

  const createSkuMutation = useMutation({
    mutationFn: async () => {
      const parsed = createSkuSchema.safeParse({
        sku_code: skuCode,
        name: productName,
        category_id: categoryId || undefined,
        base_unit_id: baseUnitId,
        min_stock_level: minStock,
        base_selling_price: basePrice,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Thông tin sản phẩm không hợp lệ.');
      }

      const supabase = requireSupabase();
      const { data: prod, error: prodErr } = await supabase
        .from('products')
        .insert({
          name: parsed.data.name,
          category_id: parsed.data.category_id || null,
        })
        .select('id')
        .single();
      if (prodErr || !prod) throw prodErr ?? new Error('Không thể tạo sản phẩm.');

      const { data: sku, error: skuErr } = await supabase
        .from('product_skus')
        .insert({
          product_id: prod.id,
          sku_code: parsed.data.sku_code.toUpperCase(),
          name: parsed.data.name,
          base_unit_id: parsed.data.base_unit_id,
          allow_fractional: allowFractional,
          min_stock_level: String(parsed.data.min_stock_level),
        })
        .select('id')
        .single();
      if (skuErr || !sku) throw skuErr ?? new Error('Không thể tạo mã SKU.');

      // Auto-create base unit conversion (retail selling price)
      const { error: convErr } = await supabase.from('sku_unit_conversions').insert({
        sku_id: sku.id,
        unit_id: parsed.data.base_unit_id,
        factor_to_base: '1',
        selling_price: parsed.data.base_selling_price,
        is_purchase_unit: !enableBulkUnit,
        is_sales_unit: true,
      });
      if (convErr) throw convErr;

      // Optional wholesale / carton unit with independent selling price
      if (enableBulkUnit && bulkUnitId && bulkUnitId !== parsed.data.base_unit_id) {
        const factorNum = Number(bulkFactor);
        const bulkPriceNum = Math.round(Number(bulkPrice));
        if (!Number.isFinite(factorNum) || factorNum <= 0) {
          throw new Error('Hệ số quy đổi thùng/lô phải lớn hơn 0.');
        }
        if (!Number.isFinite(bulkPriceNum) || bulkPriceNum < 0) {
          throw new Error('Giá bán sỉ thùng/lô không hợp lệ.');
        }
        const { error: bulkErr } = await supabase.from('sku_unit_conversions').insert({
          sku_id: sku.id,
          unit_id: bulkUnitId,
          factor_to_base: String(factorNum),
          selling_price: bulkPriceNum,
          is_purchase_unit: true,
          is_sales_unit: true,
        });
        if (bulkErr) throw bulkErr;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.skus });
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      toast.success('Đã thêm sản phẩm kèm giá bán lẻ & giá bán sỉ.');
      setCreateOpen(false);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      setFormError(msg);
      toast.error(msg);
    },
  });

  const upsertConversionMutation = useMutation({
    mutationFn: async () => {
      if (!convSku) return;
      const parsed = conversionSchema.safeParse({
        unit_id: convUnitId,
        factor_to_base: convFactor,
        selling_price: convIsSales ? convPrice : null,
        is_purchase_unit: convIsPurchase,
        is_sales_unit: convIsSales,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Cấu hình quy đổi không hợp lệ.');
      }

      const supabase = requireSupabase();
      const wholesaleNum =
        convIsSales && convWholesalePrice.trim() !== '' ? Math.max(0, Math.round(Number(convWholesalePrice))) : null;
      const cafeNum =
        convIsSales && convCafePrice.trim() !== '' ? Math.max(0, Math.round(Number(convCafePrice))) : null;

      const existing = convSku.conversions.find((c) => c.unit_id === parsed.data.unit_id);
      if (existing) {
        const { error } = await supabase
          .from('sku_unit_conversions')
          .update({
            factor_to_base: String(parsed.data.factor_to_base),
            selling_price: parsed.data.selling_price,
            wholesale_price: wholesaleNum,
            cafe_price: cafeNum,
            is_purchase_unit: parsed.data.is_purchase_unit,
            is_sales_unit: parsed.data.is_sales_unit,
            is_active: true,
          })
          .eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('sku_unit_conversions').insert({
          sku_id: convSku.id,
          unit_id: parsed.data.unit_id,
          factor_to_base: String(parsed.data.factor_to_base),
          selling_price: parsed.data.selling_price,
          wholesale_price: wholesaleNum,
          cafe_price: cafeNum,
          is_purchase_unit: parsed.data.is_purchase_unit,
          is_sales_unit: parsed.data.is_sales_unit,
        });
        if (error) throw error;
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.skus });
      toast.success('Đã lưu quy đổi đơn vị và giá bán.');
      setConvSku(null);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      setConvError(msg);
      toast.error(msg);
    },
  });

  const toggleSkuMutation = useMutation({
    mutationFn: async (sku: SkuCatalogItem) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from('product_skus')
        .update({ is_active: !sku.is_active })
        .eq('id', sku.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.skus });
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      toast.success('Đã cập nhật trạng thái kinh doanh của sản phẩm.');
    },
    onError: (err) => toast.error(mapAppError(err).userMessage),
  });

  const priceHistoryQuery = useQuery({
    queryKey: ['sku-price-history', convSku?.id],
    enabled: Boolean(convSku && isAdmin),
    queryFn: async () => {
      if (!convSku) return [];
      const convIds = convSku.conversions.map((c) => c.id);
      if (convIds.length === 0) return [];
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('audit_logs')
        .select('id, action, entity_id, before_data, after_data, created_at')
        .eq('entity_type', 'sku_unit_conversions')
        .in('entity_id', convIds)
        .order('id', { ascending: false })
        .limit(10);
      if (error) throw error;
      return data;
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = catalogQuery.data?.items ?? [];
    return list.filter((item) => {
      if (statusFilter === 'active' && !item.is_active) return false;
      if (statusFilter === 'inactive' && item.is_active) return false;
      if (categoryFilter && item.category_id !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.sku_code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.category_name.toLowerCase().includes(q)
      );
    });
  }, [catalogQuery.data?.items, search, categoryFilter, statusFilter]);

  const openCreateModal = () => {
    const defaultUnit = catalogQuery.data?.units.find((u) => u.code === 'CAI') ?? catalogQuery.data?.units[0];
    const defaultBulk = catalogQuery.data?.units.find((u) => u.code === 'THUNG') ?? '';
    setSkuCode('');
    setProductName('');
    setCategoryId('');
    setBaseUnitId(defaultUnit?.id ?? '');
    setMinStock('10');
    setBasePrice('3000');
    setEnableBulkUnit(Boolean(defaultBulk));
    setBulkUnitId(typeof defaultBulk === 'string' ? defaultBulk : defaultBulk.id);
    setBulkFactor('100');
    setBulkPrice('270000');
    setAllowFractional(false);
    setFormError(null);
    setCreateOpen(true);
  };

  const openConvModal = (sku: SkuCatalogItem) => {
    setConvSku(sku);
    const defaultUnit = catalogQuery.data?.units.find((u) => u.code === 'THUNG') ?? catalogQuery.data?.units[0];
    setConvUnitId(defaultUnit?.id ?? '');
    setConvFactor('100');
    setConvPrice('0');
    setConvWholesalePrice('');
    setConvCafePrice('');
    setConvIsPurchase(true);
    setConvIsSales(true);
    setConvError(null);
  };

  const columns: Column<SkuCatalogItem>[] = [
    {
      key: 'sku',
      header: 'Mã SKU',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.sku_code}</span>,
    },
    {
      key: 'name',
      header: 'Sản phẩm',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="text-xs text-ink-muted">
            {r.category_name} · ĐV cơ bản: {r.base_unit_name}
          </p>
        </div>
      ),
    },
    {
      key: 'prices',
      header: 'Quy đổi & Giá bán độc lập',
      render: (r) => (
        <div className="flex flex-wrap gap-1.5">
          {r.conversions.length === 0 ? (
            <Badge tone="warning">Chưa thiết lập giá</Badge>
          ) : (
            r.conversions.map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center gap-1 rounded border border-border bg-surface-muted px-2 py-0.5 font-mono text-[11px] text-ink"
              >
                <span>
                  {c.unit_name} (×{formatQty(Number(c.factor_to_base))})
                </span>
                {c.is_sales_unit ? (
                  c.selling_price == null ? (
                    <span className="font-semibold text-warning">· Chưa đặt giá</span>
                  ) : (
                    <span className="font-semibold text-primary">· {formatVnd(c.selling_price)}</span>
                  )
                ) : (
                  <span className="text-ink-muted">· Chỉ nhập</span>
                )}
              </span>
            ))
          )}
        </div>
      ),
    },
    {
      key: 'biz_status',
      header: 'Kinh doanh',
      render: (r) => (
        <Badge tone={r.is_active ? 'success' : 'neutral'}>
          {r.is_active ? 'Đang bán' : 'Ngừng bán'}
        </Badge>
      ),
    },
    {
      key: 'stock',
      header: 'Tồn kho',
      align: 'right',
      render: (r) => {
        const low = r.quantity_on_hand <= r.min_stock_level;
        return (
          <div className="text-right">
            <span className="font-mono text-xs font-semibold text-ink">
              {formatQty(r.quantity_on_hand)} {r.base_unit_name}
            </span>
            {low && (
              <div className="mt-0.5">
                <Badge tone="warning">Sắp hết</Badge>
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) =>
        isAdmin ? (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="outline" onClick={() => openConvModal(r)}>
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Quy đổi / Giá
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={toggleSkuMutation.isPending}
              onClick={() => toggleSkuMutation.mutate(r)}
            >
              {r.is_active ? 'Ngừng bán' : 'Mở bán'}
            </Button>
          </div>
        ) : (
          <span className="text-xs text-ink-muted">Chỉ xem</span>
        ),
    },
  ];

  const categories = catalogQuery.data?.categories ?? [];
  const units = catalogQuery.data?.units ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Danh mục</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Sản phẩm & Bảng giá</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Quản lý mã SKU, hệ số quy đổi theo từng sản phẩm và giá bán độc lập theo Thùng / Lốc / Cái.
          </p>
        </div>
        {isAdmin && (
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Thêm sản phẩm
          </Button>
        )}
      </div>

      <Card padding="none">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap gap-2">
            <div className="relative min-w-56 flex-1 max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã SKU hoặc tên sản phẩm..."
                className="h-10 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <select
              aria-label="Lọc theo danh mục"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 rounded-md border border-border-strong bg-surface px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="">Tất cả danh mục</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Lọc trạng thái kinh doanh"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="h-10 rounded-md border border-border-strong bg-surface px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="active">Đang kinh doanh</option>
              <option value="inactive">Ngừng kinh doanh</option>
              <option value="all">Tất cả trạng thái</option>
            </select>
          </div>
          <p className="font-mono text-xs text-ink-muted">{filtered.length} mã SKU</p>
        </div>

        <div className="p-4">
          {catalogQuery.isLoading ? (
            <LoadingState label="Đang tải danh sách sản phẩm..." />
          ) : catalogQuery.isError ? (
            <ErrorState
              message={mapAppError(catalogQuery.error).userMessage}
              onRetry={() => void catalogQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={filtered}
              rowKey={(r) => r.id}
              emptyTitle="Chưa có sản phẩm nào"
              emptyDescription="Thêm sản phẩm đầu tiên để bắt đầu nhập kho và bán hàng."
            />
          )}
        </div>
      </Card>

      {/* Create SKU Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Thêm sản phẩm (SKU) mới"
        description="Sau khi tạo, bạn có thể thêm các đơn vị quy đổi khác (Thùng, Lốc) với giá bán độc lập."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setFormError(null);
            createSkuMutation.mutate();
          }}
        >
          {formError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {formError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Mã SKU" required placeholder="HOP-500ML" value={skuCode} onChange={(e) => setSkuCode(e.target.value)} />
            <Select
              label="Danh mục"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              placeholder="-- Chọn danh mục --"
              options={categories.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <Input label="Tên sản phẩm" required placeholder="Hộp nhựa thực phẩm tròn 500ml" value={productName} onChange={(e) => setProductName(e.target.value)} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              label="Đơn vị cơ bản"
              required
              value={baseUnitId}
              onChange={(e) => setBaseUnitId(e.target.value)}
              options={units.filter((u) => u.is_active).map((u) => ({ value: u.id, label: `${u.name} (${u.code})` }))}
            />
            <Input
              label="Giá bán lẻ (VND)"
              type="number"
              min={0}
              required
              value={basePrice}
              onChange={(e) => setBasePrice(e.target.value)}
            />
            <Input
              label="Tồn tối thiểu"
              type="number"
              min={0}
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
            />
          </div>
          <div className="space-y-3 rounded-md border border-border bg-surface-muted/70 p-3.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={enableBulkUnit}
                onChange={(e) => setEnableBulkUnit(e.target.checked)}
                className="h-4 w-4 rounded border-border-strong"
              />
              Cấu hình đơn vị Nhập hàng &amp; Bán sỉ (Thùng / Lô giá khác bán lẻ)
            </label>
            {enableBulkUnit && (
              <div className="grid gap-3 sm:grid-cols-3">
                <Select
                  label="Đơn vị sỉ / nhập"
                  value={bulkUnitId}
                  onChange={(e) => setBulkUnitId(e.target.value)}
                  options={units
                    .filter((u) => u.is_active && u.id !== baseUnitId)
                    .map((u) => ({ value: u.id, label: `${u.name} (${u.code})` }))}
                />
                <Input
                  label="Số lượng / 1 Thùng"
                  type="number"
                  step="any"
                  min={1}
                  placeholder="Ví dụ: 100"
                  value={bulkFactor}
                  onChange={(e) => setBulkFactor(e.target.value)}
                />
                <Input
                  label="Giá bán sỉ / Thùng (VND)"
                  type="number"
                  min={0}
                  placeholder="Ví dụ: 270000"
                  value={bulkPrice}
                  onChange={(e) => setBulkPrice(e.target.value)}
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={allowFractional}
              onChange={(e) => setAllowFractional(e.target.checked)}
              className="h-4 w-4 rounded border-border-strong"
            />
            Cho phép bán/nhập số lượng lẻ thập phân (ví dụ: bán theo Kg)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={createSkuMutation.isPending}>
              Tạo sản phẩm
            </Button>
          </div>
        </form>
      </Modal>

      {/* Unit Conversion & Independent Selling Price Modal */}
      <Modal
        open={Boolean(convSku)}
        onClose={() => setConvSku(null)}
        title={convSku ? `Quy đổi & Giá bán — ${convSku.sku_code}` : 'Quy đổi đơn vị'}
        description="Mỗi đơn vị đóng gói có hệ số quy đổi về đơn vị cơ bản và giá bán cấu hình độc lập."
        size="lg"
      >
        {convSku && (
          <div className="space-y-5">
            <div className="rounded-md border border-border bg-surface-muted p-3">
              <p className="text-xs font-semibold text-ink">{convSku.name}</p>
              <p className="mt-1 text-xs text-ink-muted">
                Đơn vị cơ bản: <strong className="text-ink">{convSku.base_unit_name}</strong> · Hiện có {convSku.conversions.length} cấu hình quy đổi.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {convSku.conversions.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setConvUnitId(c.unit_id);
                      setConvFactor(String(Number(c.factor_to_base)));
                      setConvPrice(c.selling_price != null ? String(c.selling_price) : '');
                      setConvWholesalePrice(c.wholesale_price != null ? String(c.wholesale_price) : '');
                      setConvCafePrice(c.cafe_price != null ? String(c.cafe_price) : '');
                      setConvIsPurchase(c.is_purchase_unit);
                      setConvIsSales(c.is_sales_unit);
                    }}
                    className="rounded border border-primary/30 bg-primary-soft px-2.5 py-1 font-mono text-[11px] font-medium text-primary hover:border-primary cursor-pointer"
                    title="Bấm để nạp sẵn vào ô chỉnh sửa bên dưới"
                  >
                    1 {c.unit_name} = {formatQty(Number(c.factor_to_base))} {convSku.base_unit_name}
                    {c.selling_price != null ? ` · ${formatVnd(c.selling_price)}` : ' · Chưa đặt giá'}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-ink-muted">
                Mẹo: Bấm vào từng thẻ đơn vị phía trên để nạp sẵn hệ số và giá vào ô chỉnh sửa bên dưới.
              </p>
            </div>

            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setConvError(null);
                upsertConversionMutation.mutate();
              }}
            >
              {convError && (
                <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
                  {convError}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-3 rounded-md border border-border bg-surface-muted/50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    1. Quy đổi số lượng
                  </p>
                  <Select
                    label="Đơn vị đóng gói"
                    required
                    value={convUnitId}
                    onChange={(e) => setConvUnitId(e.target.value)}
                    options={units.filter((u) => u.is_active).map((u) => ({ value: u.id, label: `${u.name} (${u.code})` }))}
                  />
                  <Input
                    label={`1 đơn vị này bằng bao nhiêu ${convSku.base_unit_name}?`}
                    type="number"
                    step="any"
                    min={0.000001}
                    required
                    value={convFactor}
                    onChange={(e) => setConvFactor(e.target.value)}
                  />
                </div>
                <div className="space-y-3 rounded-md border border-primary/25 bg-primary-soft/25 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                    2. Giá bán độc lập (VND)
                  </p>
                  <Input
                    label="Giá bán lẻ mặc định (VND)"
                    type="number"
                    min={0}
                    disabled={!convIsSales}
                    placeholder="Ví dụ: 270000"
                    value={convPrice}
                    onChange={(e) => setConvPrice(e.target.value)}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Giá khách sỉ / VIP"
                      type="number"
                      min={0}
                      disabled={!convIsSales}
                      placeholder="Bỏ trống = giá lẻ"
                      value={convWholesalePrice}
                      onChange={(e) => setConvWholesalePrice(e.target.value)}
                    />
                    <Input
                      label="Giá quán cà phê"
                      type="number"
                      min={0}
                      disabled={!convIsSales}
                      placeholder="Bỏ trống = giá lẻ"
                      value={convCafePrice}
                      onChange={(e) => setConvCafePrice(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2 pt-1">
                    <label className="flex items-center gap-2 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={convIsPurchase}
                        onChange={(e) => setConvIsPurchase(e.target.checked)}
                        className="h-4 w-4 rounded border-border-strong"
                      />
                      Cho phép dùng khi Nhập kho
                    </label>
                    <label className="flex items-center gap-2 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={convIsSales}
                        onChange={(e) => setConvIsSales(e.target.checked)}
                        className="h-4 w-4 rounded border-border-strong"
                      />
                      Cho phép dùng khi Bán hàng (POS)
                    </label>
                  </div>
                </div>
              </div>

              {isAdmin && (priceHistoryQuery.data?.length ?? 0) > 0 && (
                <div className="rounded-md border border-border bg-surface-muted/40 p-3">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Lịch sử thay đổi giá / quy đổi gần nhất
                  </p>
                  <div className="max-h-28 space-y-1 overflow-y-auto font-mono text-[11px]">
                    {(priceHistoryQuery.data ?? []).map((log) => {
                      const beforePrice = (log.before_data as { selling_price?: number | null } | null)?.selling_price;
                      const afterPrice = (log.after_data as { selling_price?: number | null } | null)?.selling_price;
                      return (
                        <div key={log.id} className="flex items-center justify-between text-ink-muted">
                          <span>{new Date(log.created_at).toLocaleString('vi-VN')}</span>
                          <span className="text-ink">
                            {beforePrice != null ? formatVnd(beforePrice) : 'Mới'} →{' '}
                            <strong className="text-primary">{afterPrice != null ? formatVnd(afterPrice) : '—'}</strong>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setConvSku(null)}>
                  Đóng
                </Button>
                <Button type="submit" isLoading={upsertConversionMutation.isPending}>
                  Lưu cấu hình quy đổi
                </Button>
              </div>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
