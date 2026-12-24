import { useMemo, useState } from 'react';
import {
  Banknote,
  Building2,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { DEMO_UNIT_LABELS, computeLineAmounts } from '@/features/demo/demoMath';
import { useDemo } from '@/features/demo/useDemo';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';
import type {
  DemoCartItemInput,
  DemoDiscountType,
  DemoPaymentMethod,
  DemoTransaction,
  DemoUnitCode,
} from '@/features/demo/types';

interface CartRow extends DemoCartItemInput {
  rowId: string;
}

export function DemoPosPage() {
  const { state, createSale } = useDemo();
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartRow[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<DemoPaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<DemoTransaction | null>(null);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter(
      (p) => !q || p.name.toLowerCase().includes(q) || p.skuCode.toLowerCase().includes(q),
    );
  }, [state.products, search]);

  const addToCart = (productId: string) => {
    setError(null);
    setCart((prev) => [
      ...prev,
      {
        rowId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId,
        unitCode: 'goi',
        quantity: 1,
        discountType: 'none',
        discountValue: 0,
      },
    ]);
  };

  const updateRow = (rowId: string, patch: Partial<DemoCartItemInput>) => {
    setError(null);
    setCart((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: string) => {
    setCart((prev) => prev.filter((r) => r.rowId !== rowId));
  };

  const totals = useMemo(() => {
    const lines = cart.map((row) => {
      const product = state.products.find((p) => p.id === row.productId);
      const unit = product?.units[row.unitCode];
      const unitPrice = unit?.sellingPrice ?? 0;
      const calc = computeLineAmounts(row.quantity, unitPrice, row.discountType, row.discountValue);
      return {
        rowId: row.rowId,
        product,
        unit,
        calc,
        baseQty: 'error' in calc ? 0 : row.quantity * (unit?.factorToBase ?? 1),
      };
    });

    const hasError = lines.some((line) => 'error' in line.calc);
    const subtotal = lines.reduce(
      (sum, line) => ('error' in line.calc ? sum : sum + line.calc.gross),
      0,
    );
    const discount = lines.reduce(
      (sum, line) => ('error' in line.calc ? sum : sum + line.calc.discountAmount),
      0,
    );
    const total = lines.reduce(
      (sum, line) => ('error' in line.calc ? sum : sum + line.calc.lineTotal),
      0,
    );

    return { subtotal, discount, total, hasError, lines };
  }, [cart, state.products]);

  const handleCheckout = () => {
    setError(null);
    const res = createSale(cart, paymentMethod, note);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setReceipt(res.data);
    setCart([]);
    setNote('');
  };

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Bán hàng POS (DEMO)</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Chọn đơn vị Thùng / Gói / Cái với giá bán độc lập, chiết khấu theo dòng và xem trước hóa đơn nhiệt 80mm.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-12 print:hidden">
        {/* Product picker */}
        <Card className="xl:col-span-5">
          <CardHeader title="Chọn sản phẩm" description="Nhấn để thêm vào giỏ hàng" />
          <CardContent className="space-y-3 p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên sản phẩm hoặc SKU..."
                className="block w-full min-h-10 rounded-lg border border-border bg-surface pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3 text-left transition-colors hover:border-primary hover:bg-primary-soft/25 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      <span className="font-mono">{p.skuCode}</span> · Tồn:{' '}
                      <strong className={p.stockQty <= p.minStockLevel ? 'text-warning' : 'text-ink'}>
                        {formatQty(p.stockQty)}
                      </strong>{' '}
                      cái
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right text-xs tabular-nums">
                      <p className="font-semibold text-primary">{formatVnd(p.units.goi.sellingPrice)}/gói</p>
                      <p className="text-ink-muted">{formatVnd(p.units.cai.sellingPrice)}/cái</p>
                    </div>
                    <Plus className="h-4 w-4 text-primary" aria-hidden="true" />
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Cart & checkout */}
        <Card className="xl:col-span-7">
          <CardHeader
            title={`Giỏ hàng (${cart.length} dòng)`}
            description="Chiết khấu chỉ áp dụng ở từng dòng (VND hoặc %)"
          />
          <CardContent className="space-y-4 p-4">
            {error && (
              <div role="alert" className="rounded-lg border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-xs font-medium text-danger">
                {error}
              </div>
            )}

            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-14 text-center text-ink-muted">
                <ShoppingCart className="h-7 w-7 opacity-50" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium">Chưa có sản phẩm nào trong giỏ</p>
                <p className="text-xs">Chọn sản phẩm bên trái để bắt đầu lập hóa đơn demo.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {totals.lines.map((line) => {
                  const row = cart.find((r) => r.rowId === line.rowId);
                  if (!row || !line.product) return null;

                  return (
                    <div key={row.rowId} className="rounded-lg border border-border bg-surface p-3 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-ink">{line.product.name}</p>
                          <p className="text-xs text-ink-muted">
                            <span className="font-mono">{line.product.skuCode}</span> · Trừ kho:{' '}
                            <strong>{formatQty(line.baseQty)}</strong> cái
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeRow(row.rowId)}
                          aria-label="Xóa dòng"
                          className="rounded p-1.5 text-ink-muted hover:bg-danger-soft hover:text-danger"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-4">
                        <select
                          aria-label="Đơn vị bán"
                          value={row.unitCode}
                          onChange={(e) => updateRow(row.rowId, { unitCode: e.target.value as DemoUnitCode })}
                          className="min-h-9 rounded-lg border border-border px-2 text-xs"
                        >
                          {(['thung', 'goi', 'cai'] as const).map((code) => (
                            <option key={code} value={code}>
                              {DEMO_UNIT_LABELS[code]} ({formatVnd(line.product!.units[code].sellingPrice)})
                            </option>
                          ))}
                        </select>

                        <input
                          type="number"
                          aria-label="Số lượng"
                          min={1}
                          step={1}
                          value={row.quantity}
                          onChange={(e) => updateRow(row.rowId, { quantity: Number(e.target.value) })}
                          className="min-h-9 rounded-lg border border-border px-2.5 text-xs tabular-nums"
                        />

                        <select
                          aria-label="Loại chiết khấu"
                          value={row.discountType}
                          onChange={(e) =>
                            updateRow(row.rowId, {
                              discountType: e.target.value as DemoDiscountType,
                              discountValue: 0,
                            })
                          }
                          className="min-h-9 rounded-lg border border-border px-2 text-xs"
                        >
                          <option value="none">Không giảm</option>
                          <option value="fixed_vnd">Giảm tiền (đ)</option>
                          <option value="percent">Giảm (%)</option>
                        </select>

                        <input
                          type="number"
                          aria-label="Giá trị chiết khấu"
                          min={0}
                          disabled={row.discountType === 'none'}
                          value={row.discountValue}
                          onChange={(e) => updateRow(row.rowId, { discountValue: Number(e.target.value) })}
                          placeholder="0"
                          className="min-h-9 rounded-lg border border-border px-2.5 text-xs tabular-nums disabled:bg-surface-muted"
                        />
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        {'error' in line.calc ? (
                          <span className="font-medium text-danger">{line.calc.error}</span>
                        ) : (
                          <>
                            <span className="text-ink-muted">
                              Giảm: {formatVnd(line.calc.discountAmount)}
                            </span>
                            <span className="font-semibold text-ink tabular-nums">
                              Thành tiền: {formatVnd(line.calc.lineTotal)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('cash')}
                  className={`flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium cursor-pointer ${
                    paymentMethod === 'cash'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border bg-surface text-ink-muted'
                  }`}
                >
                  <Banknote className="h-4 w-4" aria-hidden="true" />
                  Tiền mặt
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bank_transfer')}
                  className={`flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium cursor-pointer ${
                    paymentMethod === 'bank_transfer'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border bg-surface text-ink-muted'
                  }`}
                >
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                  Chuyển khoản
                </button>
              </div>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú hóa đơn (tùy chọn)..."
                className="block w-full min-h-10 rounded-lg border border-border px-3 text-sm"
              />

              <div className="space-y-1 rounded-lg bg-surface-muted p-3.5 text-sm">
                <div className="flex justify-between text-ink-muted">
                  <span>Tạm tính</span>
                  <span className="tabular-nums">{formatVnd(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-ink-muted">
                  <span>Tổng chiết khấu dòng</span>
                  <span className="tabular-nums">-{formatVnd(totals.discount)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-ink">
                  <span>Khách cần trả</span>
                  <span className="tabular-nums text-primary">{formatVnd(totals.total)}</span>
                </div>
              </div>

              <Button
                size="lg"
                className="w-full"
                disabled={cart.length === 0 || totals.hasError}
                onClick={handleCheckout}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Thanh toán & Xem hóa đơn 80mm (DEMO)
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Printable 80mm Thermal Receipt Preview */}
      {receipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Hóa đơn nhiệt 80mm"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 print:static print:bg-transparent print:p-0"
        >
          <div className="w-full max-w-[340px] rounded-xl bg-white p-5 shadow-2xl print:max-w-[80mm] print:rounded-none print:shadow-none">
            <div className="mb-3 flex items-center justify-between print:hidden">
              <Badge tone="warning">HÓA ĐƠN DEMO (80mm)</Badge>
              <button
                type="button"
                aria-label="Đóng hóa đơn"
                onClick={() => setReceipt(null)}
                className="rounded p-1 text-ink-muted hover:bg-surface-muted"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="font-mono text-[12px] leading-relaxed text-black">
              <div className="border-b border-dashed border-black/40 pb-2 text-center">
                <p className="text-sm font-bold">PLASTISTOCK — DEMO</p>
                <p>HÓA ĐƠN BÁN HÀNG (80mm)</p>
                <p className="text-[11px]">Số: {receipt.docNumber}</p>
                <p className="text-[11px]">{formatDateTime(receipt.createdAt)}</p>
              </div>

              <div className="divide-y divide-dashed divide-black/30 py-2">
                {receipt.items.map((item, idx) => (
                  <div key={`${item.skuCodeSnapshot}-${idx}`} className="py-1.5">
                    <p className="font-semibold">{item.productNameSnapshot}</p>
                    <div className="flex justify-between">
                      <span>
                        {item.enteredQty} {item.unitNameSnapshot} × {formatVnd(item.unitPriceSnapshot)}
                      </span>
                      <span>{formatVnd(item.lineTotal)}</span>
                    </div>
                    {item.discountAmount > 0 && (
                      <p className="text-[11px]">Giảm dòng: -{formatVnd(item.discountAmount)}</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-0.5 border-t border-dashed border-black/40 pt-2">
                <div className="flex justify-between">
                  <span>Tạm tính:</span>
                  <span>{formatVnd(receipt.subtotalAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Chiết khấu:</span>
                  <span>-{formatVnd(receipt.discountTotal)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold">
                  <span>TỔNG CỘNG:</span>
                  <span>{formatVnd(receipt.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span>Thanh toán:</span>
                  <span>{receipt.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</span>
                </div>
              </div>

              <p className="mt-3 border-t border-dashed border-black/40 pt-2 text-center text-[10px]">
                DỮ LIỆU DEMO — KHÔNG CÓ GIÁ TRỊ PHÁP LÝ
              </p>
            </div>

            <div className="mt-4 flex gap-2 print:hidden">
              <Button variant="outline" size="sm" className="flex-1" onClick={() => setReceipt(null)}>
                Đóng
              </Button>
              <Button size="sm" className="flex-1" onClick={() => window.print()}>
                <Printer className="h-4 w-4" aria-hidden="true" />
                In 80mm
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
