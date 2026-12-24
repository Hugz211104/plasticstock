import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'code', header: 'Mã NCC', render: () => null },
  { key: 'name', header: 'Tên nhà cung cấp', render: () => null },
  { key: 'phone', header: 'Số điện thoại', render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
];

export function SuppliersPage() {
  return (
    <ModulePlaceholder
      title="Nhà cung cấp"
      description="Quản lý thông tin nhà cung cấp nhựa nguyên liệu và thành phẩm phục vụ phiếu nhập kho."
      columns={COLUMNS}
      emptyTitle="Chưa có nhà cung cấp nào"
      emptyDescription="Dữ liệu nhà cung cấp từ bảng suppliers sẽ xuất hiện tại đây sau khi áp dụng migrations."
      plannedNotes={[
        'Cả hai tài khoản đang hoạt động có quyền xem, tạo và cập nhật nhà cung cấp; mọi thay đổi đều ghi vào audit_logs.',
        'Ràng buộc ON DELETE RESTRICT đảm bảo không mất lịch sử phiếu nhập và công nợ phải trả.',
      ]}
    />
  );
}
