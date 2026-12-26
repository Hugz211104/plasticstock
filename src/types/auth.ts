export type UserRole = 'ADMIN' | 'SALES' | 'WAREHOUSE';

export interface UserProfile {
  id: string;
  full_name: string;
  phone?: string | null;
  cccd?: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Quản trị viên',
  SALES: 'Nhân viên bán hàng',
  WAREHOUSE: 'Nhân viên kho',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  ADMIN: 'Toàn quyền quản trị: sản phẩm, giá bán, POS, nhập/xuất/kiểm kê kho, báo cáo lãi lỗ và tài khoản.',
  SALES: 'Bán hàng POS, in hóa đơn 80mm, xem tồn kho và giá bán. Không sửa giá, không nhập/xuất kho hay xem lợi nhuận.',
  WAREHOUSE: 'Nhập hàng theo thùng, xuất kho, kiểm kê, điều chỉnh quy đổi. Không bán hàng POS hay xem báo cáo doanh thu/lợi nhuận.',
};

export function hasAnyRole(role: UserRole | null | undefined, allowed: readonly UserRole[]): boolean {
  if (!role) return false;
  return allowed.includes(role);
}
