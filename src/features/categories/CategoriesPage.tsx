import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'code', header: 'Mã danh mục', render: () => null },
  { key: 'name', header: 'Tên danh mục', render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
];

export function CategoriesPage() {
  return (
    <ModulePlaceholder
      title="Danh mục hàng hóa"
      description="Phân nhóm sản phẩm nhựa (ống nước, màng bọc, túi nilon, hộp nhựa, phụ kiện)."
      columns={COLUMNS}
      emptyTitle="Chưa có danh mục hàng hóa"
      emptyDescription="Danh mục sản phẩm từ bảng categories sẽ hiển thị sau khi khởi tạo cơ sở dữ liệu."
      plannedNotes={[
        'Cả hai tài khoản đang hoạt động đều có quyền tạo hoặc chỉnh sửa danh mục (RLS kiểm soát tài khoản active).',
        'Không xóa cứng danh mục đang gắn với sản phẩm — sử dụng trạng thái ngừng hoạt động.',
      ]}
    />
  );
}
