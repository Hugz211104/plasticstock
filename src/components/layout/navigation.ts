import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Boxes,
  FolderTree,
  LayoutDashboard,
  Package,
  ReceiptText,
  ShoppingCart,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { UserRole } from '@/types/auth';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  section: 'overview' | 'sales' | 'catalog' | 'warehouse' | 'admin';
  allowedRoles: readonly UserRole[];
}

export const NAV_SECTIONS: Record<NavItem['section'], string> = {
  overview: 'Tổng quan',
  sales: 'Bán hàng & Công nợ',
  catalog: 'Danh mục',
  warehouse: 'Nghiệp vụ kho',
  admin: 'Báo cáo & Quản trị',
};

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard, section: 'overview', allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/pos', label: 'Bán hàng POS', icon: ShoppingCart, section: 'sales', allowedRoles: ['ADMIN', 'SALES'] },
  { to: '/orders', label: 'Lịch sử đơn hàng', icon: ReceiptText, section: 'sales', allowedRoles: ['ADMIN', 'SALES'] },
  { to: '/customers', label: 'Khách hàng & Công nợ', icon: UserCheck, section: 'sales', allowedRoles: ['ADMIN', 'SALES'] },
  { to: '/cashbook', label: 'Sổ quỹ & Chốt két', icon: Wallet, section: 'sales', allowedRoles: ['ADMIN', 'SALES'] },
  { to: '/products', label: 'Sản phẩm & Bảng giá', icon: Package, section: 'catalog', allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/categories', label: 'Danh mục hàng', icon: FolderTree, section: 'catalog', allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/suppliers', label: 'Nhà cung cấp', icon: Truck, section: 'catalog', allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/inventory', label: 'Tồn kho & Thẻ kho', icon: Boxes, section: 'warehouse', allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/receipts', label: 'Phiếu nhập kho', icon: ArrowDownToLine, section: 'warehouse', allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/issues', label: 'Phiếu xuất kho', icon: ArrowUpFromLine, section: 'warehouse', allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/reports', label: 'Báo cáo lãi lỗ', icon: BarChart3, section: 'admin', allowedRoles: ['ADMIN'] },
  { to: '/users', label: 'Nhân sự & Kiểm toán', icon: Users, section: 'admin', allowedRoles: ['ADMIN'] },
  { to: '/users/create', label: 'Tạo tài khoản nhân viên', icon: UserPlus, section: 'admin', allowedRoles: ['ADMIN'] },
];
