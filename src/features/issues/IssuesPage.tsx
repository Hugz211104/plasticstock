import { ModulePlaceholder } from '@/components/common/ModulePlaceholder';

const COLUMNS = [
  { key: 'doc_number', header: 'Số phiếu xuất', render: () => null },
  { key: 'warehouse', header: 'Kho xuất', render: () => null },
  { key: 'status', header: 'Trạng thái', render: () => null },
  { key: 'created_at', header: 'Ngày tạo', align: 'right' as const, render: () => null },
];

export function IssuesPage() {
  return (
    <ModulePlaceholder
      title="Phiếu xuất kho"
      description="Tạo nháp, gửi duyệt và ghi sổ chứng từ xuất hàng (stock_documents — loại issue)."
      columns={COLUMNS}
      emptyTitle="Chưa có phiếu xuất kho nào"
      emptyDescription="Danh sách phiếu xuất kho sẽ hiển thị sau khi kết nối bảng stock_documents và RPC."
      plannedNotes={[
        'Tự động quy đổi số lượng đơn vị đóng gói về đơn vị cơ bản khi ghi sổ.',
        'Chặn ghi sổ toàn bộ chứng từ nếu bất kỳ mã hàng nào không đủ tồn kho (INSUFFICIENT_STOCK).',
        'Lưu ảnh chụp hệ số quy đổi trên từng dòng phiếu và dòng sổ kho.',
      ]}
    />
  );
}
