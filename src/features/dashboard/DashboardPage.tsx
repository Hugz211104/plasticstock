import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';
import { MovementChart } from '@/features/dashboard/MovementChart';

const KPI_SLOTS = [
  { label: 'Mã hàng (SKU)', helper: 'Chưa có dữ liệu tồn kho' },
  { label: 'Sắp hết hàng', helper: 'Chưa có ngưỡng hoạt động' },
  { label: 'Phiếu chờ xử lý', helper: 'Chưa có chứng từ nháp' },
  { label: 'Xuất / nhập hôm nay', helper: 'Chưa phát sinh sổ kho' },
] as const;

const RECENT_COLUMNS: readonly DataTableColumn<Record<string, never>>[] = [
  { key: 'doc_number', header: 'Số chứng từ', render: () => null },
  { key: 'doc_type', header: 'Loại phiếu', render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
  { key: 'created_at', header: 'Thời gian', align: 'right', render: () => null },
];

export function DashboardPage() {
  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Bảng điều hành</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Tổng quan kho hàng</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Trạng thái vận hành thực tế hiển thị sau khi kết nối cơ sở dữ liệu PostgreSQL.
          </p>
        </div>
        <Badge tone="neutral">Chưa có dữ liệu giao dịch</Badge>
      </div>

      {/* Hairline-divided KPI ledger strip — no floating icon-circle cards */}
      <section
        aria-label="Chỉ số tổng quan"
        className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x"
      >
        {KPI_SLOTS.map((slot, idx) => (
          <div
            key={slot.label}
            className={`p-5 ${idx < 2 ? 'sm:border-b xl:border-b-0 sm:border-border' : ''} ${idx % 2 === 1 ? 'sm:border-l xl:border-l-0 sm:border-border' : ''}`}
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">{slot.label}</p>
            <p className="mt-2.5 text-3xl font-semibold tabular-nums text-ink-muted">—</p>
            <p className="mt-1 text-xs text-ink-muted">{slot.helper}</p>
          </div>
        ))}
      </section>

      <Card>
        <CardHeader
          title="Biến động nhập / xuất theo ngày"
          description="Tổng hợp từ bảng inventory_ledger (múi giờ Asia/Ho_Chi_Minh)."
        />
        <CardContent>
          <MovementChart data={[]} />
        </CardContent>
      </Card>

      <section aria-label="Chứng từ gần đây" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Chứng từ kho gần đây</h2>
          <Badge tone="info">Sẵn sàng kết nối RPC</Badge>
        </div>
        <DataTable
          columns={RECENT_COLUMNS}
          data={[]}
          getRowKey={() => ''}
          caption="Danh sách chứng từ kho gần đây"
          emptyTitle="Chưa có chứng từ nào được ghi nhận"
          emptyDescription="Phiếu nhập, phiếu xuất và phiếu bán hàng từ bảng stock_documents sẽ xuất hiện tại đây."
        />
      </section>
    </div>
  );
}
