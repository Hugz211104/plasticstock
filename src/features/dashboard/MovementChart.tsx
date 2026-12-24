import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState } from '@/components/common/EmptyState';

export interface DailyMovementPoint {
  dateLabel: string;
  receivedQty: number;
  issuedQty: number;
}

export function MovementChart({ data }: { data: readonly DailyMovementPoint[] }) {
  if (data.length === 0) {
    return (
      <EmptyState
        title="Chưa có dữ liệu biểu đồ"
        description="Không hiển thị số liệu giả lập. Biểu đồ sẽ tự động cập nhật khi có chứng từ đã ghi sổ trong inventory_ledger."
      />
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
        <BarChart data={[...data]}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="dateLabel" tick={{ fontSize: 12 }} />
          <YAxis tick={{ fontSize: 12 }} />
          <Tooltip />
          <Bar dataKey="receivedQty" name="Nhập kho" fill="#1f6b3a" radius={[2, 2, 0, 0]} />
          <Bar dataKey="issuedQty" name="Xuất kho" fill="#525252" radius={[2, 2, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
