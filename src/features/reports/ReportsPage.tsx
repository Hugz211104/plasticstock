import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'sku_code', header: 'Mã hàng (SKU)', render: () => null },
  { key: 'received', header: 'Tổng nhập', align: 'right' as const, render: () => null },
  { key: 'issued', header: 'Tổng xuất', align: 'right' as const, render: () => null },
  { key: 'closing', header: 'Tồn cuối kỳ', align: 'right' as const, render: () => null },
];

export function ReportsPage() {
  return (
    <ModulePlaceholder
      title="Báo cáo & Đối soát kho"
      description="Báo cáo nhập xuất tồn, lợi nhuận gộp theo giá vốn snapshot, cảnh báo sắp hết hàng và đối soát sổ kho."
      columns={COLUMNS}
      emptyTitle="Chưa có dữ liệu báo cáo"
      emptyDescription="Báo cáo tổng hợp sẽ được truy vấn trực tiếp từ inventory_ledger và hàm reconcile_inventory."
      plannedNotes={[
        'Chỉ tổng hợp chứng từ đã ghi sổ (posted) và phiếu đảo (reversal) theo múi giờ Asia/Ho_Chi_Minh.',
        'Tích hợp kiểm tra đối soát reconcile_inventory() đảm bảo độ lệch số lượng và giá trị tồn kho = 0.',
        'Đề xuất MVP: ưu tiên hóa đơn nhiệt 80mm; xuất báo cáo A4 ở bước mở rộng.',
      ]}
    />
  );
}
