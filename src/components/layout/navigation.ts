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

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  section: 'overview' | 'catalog' | 'warehouse' | 'admin';
}

export const NAV_SECTIONS: Record<NavItem['section'], string> = {
  overview: 'Tổng quan',
  catalog: 'Danh mục',
  warehouse: 'Nghiệp vụ kho',
  admin: 'Báo cáo & Tài khoản',
};

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard, section: 'overview' },
  { to: '/products', label: 'Sản phẩm', icon: Package, section: 'catalog' },
  { to: '/categories', label: 'Danh mục hàng', icon: FolderTree, section: 'catalog' },
  { to: '/suppliers', label: 'Nhà cung cấp', icon: Truck, section: 'catalog' },
  { to: '/inventory', label: 'Tồn kho', icon: Boxes, section: 'warehouse' },
  { to: '/receipts', label: 'Phiếu nhập', icon: ArrowDownToLine, section: 'warehouse' },
  { to: '/issues', label: 'Phiếu xuất', icon: ArrowUpFromLine, section: 'warehouse' },
  { to: '/reports', label: 'Báo cáo', icon: BarChart3, section: 'admin' },
  { to: '/users', label: 'Tài khoản & Nhật ký', icon: Users, section: 'admin' },
];
