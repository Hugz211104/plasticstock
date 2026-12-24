import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { DemoProvider } from '@/features/demo/DemoProvider';
import { DemoLayout } from '@/features/demo/DemoLayout';
import { DemoDashboardPage } from '@/features/demo/DemoDashboardPage';
import { DemoProductsPage } from '@/features/demo/DemoProductsPage';
import { DemoPosPage } from '@/features/demo/DemoPosPage';
import { DemoInventoryPage } from '@/features/demo/DemoInventoryPage';
import { DemoReportsPage } from '@/features/demo/DemoReportsPage';
import { useDemo } from '@/features/demo/useDemo';
import { ErrorState } from '@/components/common/ErrorState';
import type { DemoRole } from '@/features/demo/types';

function DemoRoleGuard({
  allowed,
  children,
}: {
  allowed: readonly DemoRole[];
  children: ReactNode;
}) {
  const { state, activeAccount } = useDemo();
  if (!allowed.includes(state.activeRole)) {
    return (
      <ErrorState
        title="Không có quyền truy cập chức năng này"
        message={`Tài khoản Demo hiện tại (${activeAccount.label}) không được phép mở màn hình này. Bạn có thể chuyển sang vai trò khác ở góc trên hoặc thanh bên trái để kiểm thử phân quyền.`}
      />
    );
  }
  return <>{children}</>;
}

export function DemoApp() {
  return (
    <DemoProvider>
      <Routes>
        <Route element={<DemoLayout />}>
          <Route index element={<DemoDashboardPage />} />
          <Route path="products" element={<DemoProductsPage />} />
          <Route
            path="pos"
            element={
              <DemoRoleGuard allowed={['ADMIN', 'SALES']}>
                <DemoPosPage />
              </DemoRoleGuard>
            }
          />
          <Route
            path="inventory"
            element={
              <DemoRoleGuard allowed={['ADMIN', 'WAREHOUSE']}>
                <DemoInventoryPage />
              </DemoRoleGuard>
            }
          />
          <Route
            path="reports"
            element={
              <DemoRoleGuard allowed={['ADMIN']}>
                <DemoReportsPage />
              </DemoRoleGuard>
            }
          />
          <Route path="*" element={<Navigate to="/demo" replace />} />
        </Route>
      </Routes>
    </DemoProvider>
  );
}
