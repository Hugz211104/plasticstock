import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'sku_code', header: 'Mã hàng (SKU)', render: () => null },
  { key: 'name', header: 'Tên hàng hóa', render: () => null },
  { key: 'warehouse', header: 'Kho hàng', render: () => null },
  { key: 'quantity', header: 'Tồn hiện tại', align: 'right' as const, render: () => null },
  { key: 'status', header: 'Tình trạng', render: () => null },
];

export function InventoryPage() {
  return (
    <ModulePlaceholder
      title="Tồn kho & Sổ kho"
      description="Theo dõi số lượng tồn kho hiện tại (inventory_balances) và lịch sử xuất nhập tồn bất biến (inventory_ledger)."
      columns={COLUMNS}
      emptyTitle="Chưa có dữ liệu tồn kho"
      emptyDescription="Tồn kho thực tế được cập nhật hoàn toàn từ các hàm RPC nguyên tử trong PostgreSQL."
      plannedNotes={[
        'Frontend tuyệt đối không ghi trực tiếp vào inventory_balances hoặc inventory_ledger.',
        'Chống âm kho đồng thời bằng khóa dòng FOR UPDATE theo thứ tự xác định và ràng buộc CHECK >= 0.',
        'Hỗ trợ đối soát tồn kho so sánh inventory_balances với tổng inventory_ledger.',
      ]}
    />
  );
}
