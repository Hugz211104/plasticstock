import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Clock,
  type LucideIcon,
} from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';
import { MovementChart } from '@/features/dashboard/MovementChart';

interface KpiPlaceholderItem {
  label: string;
  helper: string;
  icon: LucideIcon;
}

const KPI_SLOTS: readonly KpiPlaceholderItem[] = [
  {
    label: 'Mã hàng (SKU) đang theo dõi',
    helper: 'Chưa có dữ liệu tồn kho',
    icon: Boxes,
  },
  {
    label: 'Cảnh báo sắp hết hàng',
    helper: 'Chưa có ngưỡng tồn kho hoạt động',
    icon: AlertTriangle,
  },
  {
    label: 'Phiếu chờ duyệt / ghi sổ',
    helper: 'Chưa có chứng từ chờ xử lý',
    icon: Clock,
  },
  {
    label: 'Xuất / nhập trong ngày',
    helper: 'Chưa phát sinh giao dịch sổ kho',
    icon: ArrowDownToLine,
  },
];

const RECENT_COLUMNS: readonly DataTableColumn<Record<string, never>>[] = [
  { key: 'doc_number', header: 'Số chứng từ', render: () => null },
  { key: 'doc_type', header: 'Loại phiếu', render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
  { key: 'created_at', header: 'Thời gian', align: 'right', render: () => null },
];

export function DashboardPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Tổng quan kho hàng</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Trạng thái vận hành thời gian thực sẽ hiển thị sau khi hoàn tất kết nối cơ sở dữ liệu PostgreSQL.
          </p>
        </div>
        <Badge tone="neutral">Chưa có dữ liệu giao dịch</Badge>
      </div>

      {/* Honest empty KPI slots — strictly no fake numbers */}
      <section aria-label="Chỉ số tổng quan" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPI_SLOTS.map((slot) => {
          const Icon = slot.icon;
          return (
            <Card key={slot.label}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-medium text-ink-muted">{slot.label}</p>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-ink-muted">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
                <p className="mt-3 text-2xl font-bold tabular-nums text-ink-muted">—</p>
                <p className="mt-1 text-xs text-ink-muted">{slot.helper}</p>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Chart foundation wired with Recharts + explicit empty state */}
      <Card>
        <CardHeader
          title="Biến động nhập / xuất theo ngày"
          description="Biểu đồ tổng hợp từ bảng inventory_ledger (múi giờ Asia/Ho_Chi_Minh)."
          action={
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <ArrowDownToLine className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Nhập kho
              </span>
              <span className="inline-flex items-center gap-1">
                <ArrowUpFromLine className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                Xuất kho
              </span>
            </div>
          }
        />
        <CardContent>
          <MovementChart data={[]} />
        </CardContent>
      </Card>

      {/* Recent stock documents placeholder */}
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
          emptyDescription="Phiếu nhập, phiếu xuất và phiếu điều chỉnh từ bảng stock_documents sẽ xuất hiện tại đây."
        />
      </section>
    </div>
  );
}
