import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'full_name', header: 'Họ và tên', render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
  { key: 'updated_at', header: 'Cập nhật gần nhất', align: 'right' as const, render: () => null },
];

export function UsersPage() {
  return (
    <ModulePlaceholder
      title="Tài khoản & Nhật ký thao tác"
      description="Theo dõi 2 tài khoản nội bộ có quyền nghiệp vụ ngang nhau và nhật ký kiểm toán bất biến (audit_logs)."
      columns={COLUMNS}
      emptyTitle="Chưa có dữ liệu tài khoản / nhật ký"
      emptyDescription="Hồ sơ tài khoản từ user_profiles và lịch sử thao tác từ audit_logs sẽ hiển thị sau khi áp dụng migrations."
      plannedNotes={[
        'Đã loại bỏ mô hình phân cấp OWNER / MANAGER / STAFF; hai tài khoản đang hoạt động có quyền nghiệp vụ ngang nhau.',
        'Mọi thao tác quan trọng (sửa giá, quy đổi, ghi sổ, đảo phiếu, thanh toán) đều ghi actor_id, thời gian và dữ liệu trước/sau vào audit_logs.',
        'Tài khoản bị vô hiệu hóa (is_active = false) mất quyền truy cập ngay lập tức tại tầng RLS và RPC.',
      ]}
    />
  );
}
