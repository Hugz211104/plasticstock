import { useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';
import { DEMO_UNIT_LABELS, formatPackagingBreakdown } from '@/features/demo/demoMath';
import { useDemo } from '@/features/demo/useDemo';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';
import type { DemoMovement, DemoUnitCode } from '@/features/demo/types';

type ActiveTab = 'receive' | 'issue' | 'adjust';

const MV_BADGE: Record<DemoMovement['docType'], { label: string; tone: 'info' | 'warning' | 'success' | 'primary' }> = {
  receive: { label: 'Nhập', tone: 'info' },
  issue: { label: 'Xuất', tone: 'warning' },
  sale: { label: 'Bán', tone: 'success' },
  adjust: { label: 'Điều chỉnh', tone: 'primary' },
};

export function DemoInventoryPage() {
  const { state, receiveStock, issueStock, adjustStock } = useDemo();
  const [tab, setTab] = useState<ActiveTab>('receive');
  const [productId, setProductId] = useState(state.products[0]?.id ?? '');
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('400000');
  const [unitCode, setUnitCode] = useState<DemoUnitCode>('goi');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const selectedProduct = state.products.find((p) => p.id === productId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const numQty = Number(qty);

    if (tab === 'receive') {
      const res = receiveStock(productId, numQty, Number(cost), note);
      setMsg(res.ok ? { ok: true, text: `Đã nhập kho demo (${res.data.docNumber}). WAC đã cập nhật.` } : { ok: false, text: res.error });
      if (res.ok) setNote('');
    } else if (tab === 'issue') {
      const res = issueStock(productId, unitCode, numQty, note);
      setMsg(res.ok ? { ok: true, text: `Đã xuất kho demo (${res.data.docNumber}).` } : { ok: false, text: res.error });
      if (res.ok) setNote('');
    } else {
      const res = adjustStock(productId, numQty, note, Number(cost));
      setMsg(res.ok ? { ok: true, text: `Đã điều chỉnh kiểm kê demo (${res.data.docNumber}).` } : { ok: false, text: res.error });
      if (res.ok) setNote('');
    }
  };

  const movementCols: readonly DataTableColumn<DemoMovement>[] = [
    { key: 'doc', header: 'Chứng từ', render: (m) => <span className="font-mono text-xs font-semibold">{m.docNumber}</span> },
    {
      key: 'type',
      header: 'Loại',
      render: (m) => <Badge tone={MV_BADGE[m.docType].tone}>{MV_BADGE[m.docType].label}</Badge>,
    },
    {
      key: 'product',
      header: 'Sản phẩm',
      render: (m) => (
        <div>
          <p className="text-sm font-medium text-ink">{m.productName}</p>
          <p className="text-[11px] text-ink-muted">
            {m.enteredQty} {m.unitLabel} (×{m.conversionFactor})
          </p>
        </div>
      ),
    },
    {
      key: 'delta',
      header: 'Biến động (Cái)',
      align: 'right',
      render: (m) => (
        <span className={m.qtyDelta >= 0 ? 'font-semibold text-success' : 'font-semibold text-danger'}>
          {m.qtyDelta >= 0 ? '+' : ''}
          {formatQty(m.qtyDelta)}
        </span>
      ),
    },
    {
      key: 'value',
      header: 'Giá trị vốn',
      align: 'right',
      render: (m) => <span className="text-xs">{formatVnd(m.valueDelta)}</span>,
    },
    {
      key: 'time',
      header: 'Thời gian',
      align: 'right',
      render: (m) => <span className="text-xs text-ink-muted">{formatDateTime(m.createdAt)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Kho & Sổ kho (DEMO)</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Mô phỏng nhập thùng (tính lại WAC), xuất kho, điều chỉnh kiểm kê và ngăn chặn âm kho.
        </p>
      </div>

      <Card>
        <CardHeader title="Thao tác kho mô phỏng" description="Mọi biến động đều quy đổi về đơn vị cơ bản (Cái)" />
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'receive', label: 'Nhập kho (Thùng)', icon: ArrowDownToLine },
                { id: 'issue', label: 'Xuất kho', icon: ArrowUpFromLine },
                { id: 'adjust', label: 'Điều chỉnh kiểm kê', icon: SlidersHorizontal },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMsg(null);
                  }}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium cursor-pointer ${
                    tab === item.id
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border bg-surface text-ink-muted'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {msg && (
            <div
              role="status"
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                msg.ok
                  ? 'border-success/30 bg-success-soft text-success'
                  : 'border-danger/30 bg-danger-soft text-danger'
              }`}
            >
              {msg.text}
            </div>
          )}

          <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs font-medium text-ink-muted sm:col-span-2">
              Sản phẩm
              <select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="mt-1 block w-full min-h-10 rounded-lg border border-border bg-surface px-3 text-sm text-ink"
              >
                {state.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.skuCode} — {p.name} (Tồn: {formatQty(p.stockQty)} cái)
                  </option>
                ))}
              </select>
            </label>

            {tab === 'issue' && (
              <label className="text-xs font-medium text-ink-muted">
                Đơn vị xuất
                <select
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value as DemoUnitCode)}
                  className="mt-1 block w-full min-h-10 rounded-lg border border-border bg-surface px-3 text-sm text-ink"
                >
                  {(['thung', 'goi', 'cai'] as const).map((code) => (
                    <option key={code} value={code}>
                      {DEMO_UNIT_LABELS[code]} (×{selectedProduct?.units[code].factorToBase ?? 1})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="text-xs font-medium text-ink-muted">
              {tab === 'receive' ? 'Số thùng nhập' : tab === 'adjust' ? 'Chênh lệch (+/- cái)' : 'Số lượng'}
              <input
                type="number"
                step={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1 block w-full min-h-10 rounded-lg border border-border px-3 text-sm text-ink tabular-nums"
              />
            </label>

            {(tab === 'receive' || (tab === 'adjust' && selectedProduct?.stockQty === 0)) && (
              <label className="text-xs font-medium text-ink-muted">
                {tab === 'receive' ? 'Giá nhập / thùng (VND)' : 'Giá vốn / cái (khi tồn = 0)'}
                <input
                  type="number"
                  min={1}
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  className="mt-1 block w-full min-h-10 rounded-lg border border-border px-3 text-sm text-ink tabular-nums"
                />
              </label>
            )}

            <label className="text-xs font-medium text-ink-muted sm:col-span-2">
              {tab === 'adjust' ? 'Lý do điều chỉnh (bắt buộc)' : 'Ghi chú (tùy chọn)'}
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={tab === 'adjust' ? 'Ví dụ: Kiểm kê cuối ngày lệch 2 cái' : 'Ghi chú chứng từ...'}
                className="mt-1 block w-full min-h-10 rounded-lg border border-border px-3 text-sm text-ink"
              />
            </label>

            <div className="flex items-end">
              <Button type="submit" className="w-full">
                {tab === 'receive' ? 'Xác nhận nhập' : tab === 'issue' ? 'Xác nhận xuất' : 'Ghi nhận kiểm kê'}
              </Button>
            </div>
          </form>

          {selectedProduct && (
            <div className="rounded-lg bg-surface-muted px-4 py-2.5 text-xs text-ink-muted">
              Đang chọn: <strong className="text-ink">{selectedProduct.name}</strong> · Tồn hiện tại:{' '}
              <strong className="text-ink">{formatQty(selectedProduct.stockQty)} cái</strong> (
              {formatPackagingBreakdown(selectedProduct)}) · WAC:{' '}
              <strong className="text-ink">{formatVnd(selectedProduct.averageUnitCost)}/cái</strong>
            </div>
          )}
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Lịch sử biến động sổ kho (DEMO)</h2>
        <DataTable
          columns={movementCols}
          data={state.movements}
          getRowKey={(m) => m.id}
          caption="Lịch sử sổ kho demo"
        />
      </section>
    </div>
  );
}
