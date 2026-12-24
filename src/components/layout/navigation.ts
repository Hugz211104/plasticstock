import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Boxes,
  FolderTree,
  LayoutDashboard,
  Package,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { UserRole } from '@/types/auth';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  section: 'overview' | 'catalog' | 'warehouse' | 'admin';
  allowedRoles: readonly UserRole[];
}

export const NAV_SECTIONS: Record<NavItem['section'], string> = {
  overview: 'Tổng quan',
  catalog: 'Danh mục',
  warehouse: 'Nghiệp vụ kho',
  admin: 'Báo cáo & Quản trị',
};

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard, section: 'overview', allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/products', label: 'Sản phẩm', icon: Package, section: 'catalog', allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/categories', label: 'Danh mục hàng', icon: FolderTree, section: 'catalog', allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/suppliers', label: 'Nhà cung cấp', icon: Truck, section: 'catalog', allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/inventory', label: 'Tồn kho', icon: Boxes, section: 'warehouse', allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/receipts', label: 'Phiếu nhập', icon: ArrowDownToLine, section: 'warehouse', allowedRoles: ['ADMIN', 'WAREHOUSE'] },
  { to: '/issues', label: 'Phiếu xuất', icon: ArrowUpFromLine, section: 'warehouse', allowedRoles: ['ADMIN', 'SALES', 'WAREHOUSE'] },
  { to: '/reports', label: 'Báo cáo', icon: BarChart3, section: 'admin', allowedRoles: ['ADMIN'] },
  { to: '/users', label: 'Tài khoản & Phân quyền', icon: Users, section: 'admin', allowedRoles: ['ADMIN'] },
];
