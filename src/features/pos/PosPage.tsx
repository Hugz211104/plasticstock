import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer, RotateCcw, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { createAndPostStockDocument, queryKeys, requireSupabase } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';
import type { Database, DiscountType } from '@/types/database.types';

type DocRow = Database['public']['Tables']['stock_documents']['Row'];

interface PosSalesUnit {
  unit_id: string;
  unit_name: string;
  factor_to_base: number;
  selling_price: number;
}

interface PosSku {
  id: string;
  sku_code: string;
  name: string;
  base_unit_name: string;
  stock: number;
  salesUnits: PosSalesUnit[];
}

interface CartLine {
  key: string;
  sku_id: string;
  sku_code: string;
  name: string;
  unit_id: string;
  unit_name: string;
  unit_price: number;
  quantity: number;
  discount_type: DiscountType;
  discount_value: number;
}

interface ReceiptPreviewData {
  doc_number: string;
  created_at: string;
  customer_name: string;
  payment_method: string;
  subtotal: number;
  discount_total: number;
  total: number;
  paid_amount: number;
  lines: {
    name: string;
    unit_name: string;
    quantity: number;
    unit_price: number;
    discount_amount: number;
    line_total: number;
  }[];
}

function calcLineDiscount(gross: number, type: DiscountType, value: number): number {
  if (type === 'fixed_vnd') return Math.min(gross, Math.max(0, Math.round(value)));
  if (type === 'percent') return Math.min(gross, Math.max(0, Math.round((gross * value) / 100)));
  return 0;
}

export function PosPage() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [paidInput, setPaidInput] = useState('');
  const [isCredit, setIsCredit] = useState(false);
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState<ReceiptPreviewData | null>(null);
  const [reverseDoc, setReverseDoc] = useState<DocRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const posDataQuery = useQuery({
    queryKey: ['pos-catalog'],
    queryFn: async () => {
      const supabase = requireSupabase();
      const [skusRes, convRes, unitsRes, balRes, custRes, salesRes, storeRes] = await Promise.all([
        supabase.from('product_skus').select('id, sku_code, name, base_unit_id').eq('is_active', true).order('sku_code'),
        supabase.from('sku_unit_conversions').select('*').eq('is_active', true).eq('is_sales_unit', true),
        supabase.from('units').select('id, name'),
        supabase.from('inventory_balances').select('sku_id, quantity_on_hand'),
        supabase.from('customers').select('id, code, name, phone').eq('is_active', true).order('name'),
        supabase
          .from('stock_documents')
          .select('*')
          .eq('doc_type', 'sale')
          .order('created_at', { ascending: false })
          .limit(20),
        supabase.from('store_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (skusRes.error) throw skusRes.error;
      if (convRes.error) throw convRes.error;
      if (unitsRes.error) throw unitsRes.error;
      if (balRes.error) throw balRes.error;
      if (custRes.error) throw custRes.error;
      if (salesRes.error) throw salesRes.error;
      if (storeRes.error) throw storeRes.error;

      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));
      const balMap = new Map(balRes.data.map((b) => [b.sku_id, Number(b.quantity_on_hand)]));
      const custMap = new Map(custRes.data.map((c) => [c.id, c.name]));

      const skus: PosSku[] = skusRes.data
        .map((s) => {
          const salesUnits: PosSalesUnit[] = convRes.data
            .filter((c) => c.sku_id === s.id && c.selling_price != null)
            .map((c) => ({
              unit_id: c.unit_id,
              unit_name: unitMap.get(c.unit_id) ?? '—',
              factor_to_base: Number(c.factor_to_base),
              selling_price: c.selling_price ?? 0,
            }))
            .sort((a, b) => a.factor_to_base - b.factor_to_base);

          return {
            id: s.id,
            sku_code: s.sku_code,
            name: s.name,
            base_unit_name: unitMap.get(s.base_unit_id) ?? '—',
            stock: balMap.get(s.id) ?? 0,
            salesUnits,
          };
        })
        .filter((s) => s.salesUnits.length > 0);

      return { skus, customers: custRes.data, custMap, recentSales: salesRes.data, store: storeRes.data };
    },
  });

  const totals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    for (const line of cart) {
      const gross = Math.round(line.quantity * line.unit_price);
      const disc = calcLineDiscount(gross, line.discount_type, line.discount_value);
      subtotal += gross;
      discountTotal += disc;
    }
    return { subtotal, discountTotal, total: Math.max(0, subtotal - discountTotal) };
  }, [cart]);

  const effectivePaidAmount = isCredit ? Math.max(0, Math.round(Number(paidInput || '0'))) : totals.total;

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('Phiên đăng nhập không hợp lệ.');
      if (cart.length === 0) throw new Error('Giỏ hàng đang trống.');
      if (effectivePaidAmount > totals.total) {
        throw new Error('Số tiền khách thanh toán không được vượt quá tổng tiền đơn hàng.');
      }
      if (effectivePaidAmount < totals.total && !customerId) {
        throw new Error('Đơn bán công nợ hoặc thanh toán một phần bắt buộc chọn khách hàng.');
      }

      const res = await createAndPostStockDocument({
        doc_type: 'sale',
        customer_id: customerId || null,
        note,
        created_by: user.id,
        lines: cart.map((line) => ({
          sku_id: line.sku_id,
          unit_id: line.unit_id,
          entered_quantity: line.quantity,
          discount_type: line.discount_type,
          discount_value: line.discount_value,
        })),
        initial_payment:
          effectivePaidAmount > 0 ? { amount: effectivePaidAmount, method: paymentMethod } : null,
      });

      const customerName = customerId
        ? posDataQuery.data?.custMap.get(customerId) ?? 'Khách hàng'
        : 'Khách lẻ';

      const preview: ReceiptPreviewData = {
        doc_number: res.doc_number,
        created_at: new Date().toISOString(),
        customer_name: customerName,
        payment_method: paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản',
        subtotal: totals.subtotal,
        discount_total: totals.discountTotal,
        total: totals.total,
        paid_amount: effectivePaidAmount,
        lines: cart.map((l) => {
          const gross = Math.round(l.quantity * l.unit_price);
          const disc = calcLineDiscount(gross, l.discount_type, l.discount_value);
          return {
            name: l.name,
            unit_name: l.unit_name,
            quantity: l.quantity,
            unit_price: l.unit_price,
            discount_amount: disc,
            line_total: gross - disc,
          };
        }),
      };

      return preview;
    },
    onSuccess: (preview) => {
      setReceipt(preview);
      setCart([]);
      setPaidInput('');
      setIsCredit(false);
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success(`Đã thanh toán & ghi sổ đơn ${preview.doc_number}.`);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const reverseMutation = useMutation({
    mutationFn: async () => {
      if (!reverseDoc) return;
      if (reverseReason.trim().length < 3) throw new Error('Vui lòng nhập lý do đảo đơn bán.');
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('reverse_stock_document', {
        p_document_id: reverseDoc.id,
        p_idempotency_key: createIdempotencyKey(),
        p_reason: reverseReason.trim(),
        p_refund_payments: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      toast.success('Đã đảo đơn bán, hoàn tồn kho và hoàn tiền liên quan.');
      setReverseDoc(null);
      setReverseReason('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const addToCart = (sku: PosSku, unit: PosSalesUnit) => {
    setCart((prev) => {
      const existing = prev.find((l) => l.sku_id === sku.id && l.unit_id === unit.unit_id);
      if (existing) {
        return prev.map((l) => (l.key === existing.key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          key: `${sku.id}-${unit.unit_id}`,
          sku_id: sku.id,
          sku_code: sku.sku_code,
          name: sku.name,
          unit_id: unit.unit_id,
          unit_name: unit.unit_name,
          unit_price: unit.selling_price,
          quantity: 1,
          discount_type: 'none',
          discount_value: 0,
        },
      ];
    });
  };

  const filteredSkus = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = posDataQuery.data?.skus ?? [];
    if (!q) return list;
    return list.filter((s) => s.sku_code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
  }, [posDataQuery.data?.skus, search]);

  if (posDataQuery.isLoading) {
    return <LoadingState label="Đang tải dữ liệu quầy bán hàng POS..." />;
  }
  if (posDataQuery.isError) {
    return (
      <ErrorState
        message={mapAppError(posDataQuery.error).userMessage}
        onRetry={() => void posDataQuery.refetch()}
      />
    );
  }

  const openReprintReceipt = async (doc: DocRow) => {
    try {
      const supabase = requireSupabase();
      const { data: items, error } = await supabase
        .from('stock_document_items')
        .select('*')
        .eq('document_id', doc.id);
      if (error) throw error;

      setReceipt({
        doc_number: doc.doc_number,
        created_at: doc.posted_at ?? doc.created_at,
        customer_name: doc.customer_id ? posDataQuery.data?.custMap.get(doc.customer_id) ?? 'Khách hàng' : 'Khách lẻ',
        payment_method: doc.payment_status === 'paid' ? 'Đã thanh toán' : doc.payment_status === 'partial' ? 'Thanh toán một phần' : 'Công nợ',
        subtotal: doc.subtotal_amount,
        discount_total: doc.line_discount_total,
        total: doc.total_amount,
        paid_amount: doc.paid_amount,
        lines: (items ?? []).map((item) => ({
          name: item.product_name_snapshot ?? '—',
          unit_name: item.unit_name_snapshot ?? '—',
          quantity: Number(item.entered_quantity),
          unit_price: item.unit_price_snapshot ?? 0,
          discount_amount: item.discount_amount,
          line_total: item.line_total,
        })),
      });
    } catch (err) {
      toast.error(mapAppError(err).userMessage);
    }
  };

  const storeName = posDataQuery.data?.store?.store_name || 'SONG NGUYÊN — ĐỒ NHỰA DÙNG 1 LẦN';
  const storePhone = posDataQuery.data?.store?.phone || '0934.783.971 - 0799.497.217';
  const storeAddress = posDataQuery.data?.store?.address || 'Số 1416, Đường 23/10, TP. Nha Trang, Khánh Hòa';
  const storeFooter = posDataQuery.data?.store?.receipt_footer || 'Cảm ơn quý khách đã ủng hộ Song Nguyên!';

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Bán hàng tại quầy</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">POS Bán hàng & In hóa đơn 80mm</h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 print:hidden">
        {/* Left: Product picker */}
        <div className="space-y-3 lg:col-span-7">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhanh mã SKU hoặc tên sản phẩm nhựa..."
              className="h-11 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {filteredSkus.length === 0 ? (
              <Card className="sm:col-span-2">
                <p className="text-center text-sm text-ink-muted">
                  Chưa có sản phẩm nào được bật giá bán. Hãy thêm sản phẩm và giá bán trong mục Sản phẩm.
                </p>
              </Card>
            ) : (
              filteredSkus.map((sku) => (
                <Card key={sku.id} padding="sm" className="flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-ink-muted">{sku.sku_code}</span>
                      <Badge tone={sku.stock > 0 ? 'success' : 'danger'}>
                        Tồn: {formatQty(sku.stock)} {sku.base_unit_name}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-ink">{sku.name}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sku.salesUnits.map((u) => (
                      <button
                        key={u.unit_id}
                        type="button"
                        disabled={sku.stock <= 0}
                        onClick={() => addToCart(sku, u)}
                        className="rounded border border-border-strong bg-surface-muted px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary hover:bg-primary-soft disabled:opacity-40 cursor-pointer"
                      >
                        <span className="font-medium text-ink">{u.unit_name}</span>{' '}
                        <span className="font-mono font-semibold text-primary">{formatVnd(u.selling_price)}</span>
                      </button>
                    ))}
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>

        {/* Right: Cart & Checkout */}
        <div className="lg:col-span-5">
          <Card padding="sm" className="sticky top-20 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-ink">Giỏ hàng ({cart.length})</h2>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs font-medium text-danger hover:underline cursor-pointer"
                >
                  Xóa hết
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-muted">
                Chọn sản phẩm & đơn vị (Thùng / Lốc / Cái) bên trái để thêm vào đơn.
              </p>
            ) : (
              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {cart.map((line) => {
                  const gross = Math.round(line.quantity * line.unit_price);
                  const disc = calcLineDiscount(gross, line.discount_type, line.discount_value);
                  return (
                    <div key={line.key} className="rounded-md border border-border bg-surface-muted p-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium text-ink">{line.name}</p>
                          <p className="font-mono text-[11px] text-ink-muted">
                            {line.unit_name} · {formatVnd(line.unit_price)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Xóa dòng"
                          onClick={() => setCart((prev) => prev.filter((l) => l.key !== line.key))}
                          className="text-ink-muted hover:text-danger cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-1.5">
                        <input
                          aria-label="Số lượng"
                          type="number"
                          min={1}
                          step="any"
                          value={line.quantity}
                          onChange={(e) => {
                            const q = Math.max(0.001, Number(e.target.value) || 1);
                            setCart((prev) => prev.map((l) => (l.key === line.key ? { ...l, quantity: q } : l)));
                          }}
                          className="h-8 rounded border border-border-strong bg-surface px-2 font-mono text-xs"
                        />
                        <select
                          aria-label="Loại chiết khấu"
                          value={line.discount_type}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((l) =>
                                l.key === line.key
                                  ? { ...l, discount_type: e.target.value as DiscountType, discount_value: 0 }
                                  : l,
                              ),
                            )
                          }
                          className="h-8 rounded border border-border-strong bg-surface px-1.5 text-[11px]"
                        >
                          <option value="none">Không CK</option>
                          <option value="fixed_vnd">Giảm VND</option>
                          <option value="percent">Giảm %</option>
                        </select>
                        <input
                          aria-label="Giá trị chiết khấu"
                          type="number"
                          min={0}
                          disabled={line.discount_type === 'none'}
                          value={line.discount_value}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, discount_value: Math.max(0, Number(e.target.value) || 0) } : l,
                              ),
                            )
                          }
                          className="h-8 rounded border border-border-strong bg-surface px-2 font-mono text-xs disabled:opacity-40"
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between font-mono text-[11px]">
                        <span className="text-ink-muted">{disc > 0 ? `CK: -${formatVnd(disc)}` : ''}</span>
                        <span className="font-semibold text-ink">{formatVnd(gross - disc)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-3 border-t border-border pt-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Khách hàng {isCredit && <span className="text-danger">*</span>}
                </label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-md border border-border-strong bg-surface px-2.5 text-xs text-ink"
                >
                  <option value="">Khách lẻ (trả đủ ngay)</option>
                  {(posDataQuery.data?.customers ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('cash')}
                  className={`rounded-md border py-2 text-xs font-medium cursor-pointer ${
                    paymentMethod === 'cash'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-strong bg-surface text-ink'
                  }`}
                >
                  Tiền mặt
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bank_transfer')}
                  className={`rounded-md border py-2 text-xs font-medium cursor-pointer ${
                    paymentMethod === 'bank_transfer'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-strong bg-surface text-ink'
                  }`}
                >
                  Chuyển khoản
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={isCredit}
                  onChange={(e) => setIsCredit(e.target.checked)}
                  className="h-4 w-4 rounded border-border-strong"
                />
                Bán công nợ / Trả một phần (yêu cầu chọn khách hàng)
              </label>

              {isCredit && (
                <Input
                  label="Khách thanh toán trước (VND)"
                  type="number"
                  min={0}
                  max={totals.total}
                  placeholder="0 nếu ghi nợ toàn bộ"
                  value={paidInput}
                  onChange={(e) => setPaidInput(e.target.value)}
                />
              )}

              <div className="space-y-1 rounded-md border border-border bg-surface-muted p-3 text-xs">
                <div className="flex justify-between text-ink-muted">
                  <span>Tạm tính</span>
                  <span className="font-mono">{formatVnd(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-ink-muted">
                  <span>Chiết khấu dòng</span>
                  <span className="font-mono">-{formatVnd(totals.discountTotal)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5 text-sm font-semibold text-ink">
                  <span>Tổng thanh toán</span>
                  <span className="font-mono text-primary">{formatVnd(totals.total)}</span>
                </div>
                {isCredit && (
                  <div className="flex justify-between font-mono text-xs text-warning">
                    <span>Còn ghi nợ</span>
                    <span>{formatVnd(Math.max(0, totals.total - effectivePaidAmount))}</span>
                  </div>
                )}
              </div>

              <Button
                className="w-full"
                size="lg"
                disabled={cart.length === 0}
                isLoading={checkoutMutation.isPending}
                onClick={() => checkoutMutation.mutate()}
              >
                Thanh toán & Ghi sổ đơn bán
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Recent Sales */}
      <Card padding="sm" className="print:hidden">
        <h2 className="mb-3 text-sm font-semibold text-ink">20 đơn bán hàng gần nhất</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface-muted text-ink-muted">
              <tr>
                <th className="px-3 py-2">Số đơn</th>
                <th className="px-3 py-2">Khách hàng</th>
                <th className="px-3 py-2 text-right">Tổng tiền</th>
                <th className="px-3 py-2 text-right">Đã thu</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Thời gian</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(posDataQuery.data?.recentSales ?? []).map((doc) => (
                <tr key={doc.id}>
                  <td className="px-3 py-2 font-mono font-semibold text-ink">{doc.doc_number}</td>
                  <td className="px-3 py-2 text-ink">
                    {doc.customer_id ? posDataQuery.data?.custMap.get(doc.customer_id) ?? '—' : 'Khách lẻ'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{formatVnd(doc.total_amount)}</td>
                  <td className="px-3 py-2 text-right font-mono">{formatVnd(doc.paid_amount)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={doc.status === 'posted' ? 'success' : doc.status === 'reversed' ? 'danger' : 'neutral'}>
                      {doc.status === 'posted' ? 'Đã ghi sổ' : doc.status === 'reversed' ? 'Đã đảo' : doc.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 font-mono text-ink-muted">{formatDateTime(doc.created_at)}</td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => void openReprintReceipt(doc)}>
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        In lại
                      </Button>
                      {isAdmin && doc.status === 'posted' && (
                        <Button size="sm" variant="ghost" onClick={() => setReverseDoc(doc)}>
                          <RotateCcw className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                          Đảo đơn
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Dedicated 80mm print-only sheet */}
      {receipt && (
        <div className="hidden print:block print:w-[72mm] print:mx-auto font-mono text-[11px] text-black">
          <div className="border-b border-dashed border-black pb-2 text-center">
            <p className="text-sm font-bold uppercase">{storeName}</p>
            {storeAddress && <p className="text-[10px]">{storeAddress}</p>}
            {storePhone && <p className="text-[10px]">ĐT: {storePhone}</p>}
            <p className="mt-1 font-semibold">PHIẾU BÁN HÀNG {receipt.doc_number}</p>
            <p>{formatDateTime(receipt.created_at)}</p>
          </div>
          <div className="border-b border-dashed border-black py-1.5">
            <p>Khách: {receipt.customer_name}</p>
            <p>TT: {receipt.payment_method}</p>
          </div>
          <div className="space-y-1.5 border-b border-dashed border-black py-1.5">
            {receipt.lines.map((l, idx) => (
              <div key={idx}>
                <p className="font-semibold">{l.name}</p>
                <div className="flex justify-between">
                  <span>
                    {formatQty(l.quantity)} {l.unit_name} × {formatVnd(l.unit_price)}
                  </span>
                  <span>{formatVnd(l.line_total)}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1 pt-1.5">
            <div className="flex justify-between">
              <span>Tạm tính:</span>
              <span>{formatVnd(receipt.subtotal)}</span>
            </div>
            {receipt.discount_total > 0 && (
              <div className="flex justify-between">
                <span>Chiết khấu:</span>
                <span>-{formatVnd(receipt.discount_total)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs font-bold">
              <span>TỔNG CỘNG:</span>
              <span>{formatVnd(receipt.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Đã thanh toán:</span>
              <span>{formatVnd(receipt.paid_amount)}</span>
            </div>
            {receipt.total - receipt.paid_amount > 0 && (
              <div className="flex justify-between font-semibold">
                <span>Còn nợ:</span>
                <span>{formatVnd(receipt.total - receipt.paid_amount)}</span>
              </div>
            )}
          </div>
          <p className="mt-3 text-center text-[10px]">{storeFooter}</p>
        </div>
      )}

      {/* 80mm Thermal Receipt Modal (screen preview; hidden when printing) */}
      <div className="print:hidden">
        <Modal
          open={Boolean(receipt)}
          onClose={() => setReceipt(null)}
          title="Hóa đơn bán hàng (Khổ in nhiệt 80mm)"
          size="sm"
        >
          {receipt && (
            <div className="space-y-4">
              <div className="mx-auto w-[302px] rounded border border-dashed border-border-strong bg-white p-4 font-mono text-[11px] text-black">
                <div className="border-b border-dashed border-black/40 pb-2 text-center">
                  <p className="text-sm font-bold uppercase">{storeName}</p>
                  {storeAddress && <p className="text-[10px]">{storeAddress}</p>}
                  {storePhone && <p className="text-[10px]">ĐT: {storePhone}</p>}
                  <p className="mt-1 font-semibold">PHIẾU BÁN HÀNG {receipt.doc_number}</p>
                  <p>{formatDateTime(receipt.created_at)}</p>
                </div>
                <div className="border-b border-dashed border-black/40 py-2">
                  <p>Khách: {receipt.customer_name}</p>
                  <p>TT: {receipt.payment_method}</p>
                </div>
                <div className="space-y-1.5 border-b border-dashed border-black/40 py-2">
                  {receipt.lines.map((l, idx) => (
                    <div key={idx}>
                      <p className="font-semibold">{l.name}</p>
                      <div className="flex justify-between">
                        <span>
                          {formatQty(l.quantity)} {l.unit_name} × {formatVnd(l.unit_price)}
                        </span>
                        <span>{formatVnd(l.line_total)}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="space-y-1 pt-2">
                  <div className="flex justify-between">
                    <span>Tạm tính:</span>
                    <span>{formatVnd(receipt.subtotal)}</span>
                  </div>
                  {receipt.discount_total > 0 && (
                    <div className="flex justify-between">
                      <span>Chiết khấu:</span>
                      <span>-{formatVnd(receipt.discount_total)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs font-bold">
                    <span>TỔNG CỘNG:</span>
                    <span>{formatVnd(receipt.total)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Đã thanh toán:</span>
                    <span>{formatVnd(receipt.paid_amount)}</span>
                  </div>
                  {receipt.total - receipt.paid_amount > 0 && (
                    <div className="flex justify-between font-semibold">
                      <span>Còn nợ:</span>
                      <span>{formatVnd(receipt.total - receipt.paid_amount)}</span>
                    </div>
                  )}
                </div>
                <p className="mt-3 text-center text-[10px]">{storeFooter}</p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setReceipt(null)}>
                  Đóng
                </Button>
                <Button onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  In hóa đơn 80mm
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>

      <Modal
        open={Boolean(reverseDoc)}
        onClose={() => setReverseDoc(null)}
        title={reverseDoc ? `Đảo đơn bán ${reverseDoc.doc_number}` : 'Đảo đơn bán'}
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
            placeholder="Khách trả lại toàn bộ hàng, lập nhầm đơn..."
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReverseDoc(null)}>
              Hủy
            </Button>
            <Button type="submit" variant="danger" isLoading={reverseMutation.isPending}>
              Xác nhận đảo đơn
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
