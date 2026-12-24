import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'doc_number', header: 'Số phiếu nhập', render: () => null },
  { key: 'supplier', header: 'Nhà cung cấp', render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
  { key: 'created_at', header: 'Ngày tạo', align: 'right' as const, render: () => null },
];

export function ReceiptsPage() {
  return (
    <ModulePlaceholder
      title="Phiếu nhập kho"
      description="Tạo nháp, gửi duyệt và ghi sổ chứng từ nhập hàng (stock_documents — loại receive)."
      columns={COLUMNS}
      emptyTitle="Chưa có phiếu nhập kho nào"
      emptyDescription="Các phiếu nhập ở trạng thái Nháp, Chờ duyệt, Đã ghi sổ hoặc Đã đảo sẽ hiển thị tại đây."
      plannedNotes={[
        'Nhập hàng theo đơn vị thùng (is_purchase_unit = true) với hệ số quy đổi cấu hình riêng theo từng sản phẩm.',
        'Cả hai tài khoản đang hoạt động đều có thể tạo nháp, ghi sổ nguyên tử qua post_stock_document kèm idempotency_key và cập nhật giá vốn bình quân (WAC — đề xuất).',
        'Phiếu đã ghi sổ bất biến — điều chỉnh sai sót thông qua reverse_stock_document kèm nhật ký kiểm toán.',
      ]}
    />
  );
}
