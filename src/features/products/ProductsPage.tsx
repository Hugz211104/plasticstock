import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'sku_code', header: 'Mã hàng (SKU)', render: () => null },
  { key: 'name', header: 'Tên sản phẩm', render: () => null },
  { key: 'base_unit', header: 'Đơn vị cơ bản', render: () => null },
  { key: 'min_stock', header: 'Tồn tối thiểu', align: 'right' as const, render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
];

export function ProductsPage() {
  return (
    <ModulePlaceholder
      title="Sản phẩm & Mã hàng (SKU)"
      description="Quản lý danh mục sản phẩm nhựa, quy cách SKU, đơn vị cơ bản và hệ số quy đổi đóng gói."
      columns={COLUMNS}
      emptyTitle="Chưa có sản phẩm nào"
      emptyDescription="Danh sách sản phẩm và mã SKU từ bảng products / product_skus sẽ hiển thị tại đây."
      plannedNotes={[
        'Tách rõ Sản phẩm gốc và Mã hàng (SKU) theo kích thước, độ dày, màu sắc, chất liệu (PVC, HDPE, PP, PE).',
        'Khóa đơn vị cơ bản (base_unit_id) sau khi mã hàng đã phát sinh giao dịch sổ kho.',
        'Cấu hình quy đổi đóng gói (thùng, bó, cuộn, kg, mét) trong bảng sku_unit_conversions.',
      ]}
    />
  );
}
