import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuth } from '@/hooks/useAuth';
import { isDemoEnabled } from '@/lib/env';
import { hasAnyRole, type UserRole } from '@/types/auth';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { LoginPage } from '@/features/auth/LoginPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { CategoriesPage } from '@/features/categories/CategoriesPage';
import { SuppliersPage } from '@/features/suppliers/SuppliersPage';
import { CustomersPage } from '@/features/customers/CustomersPage';
import { CashbookPage } from '@/features/cashbook/CashbookPage';
import { PosPage } from '@/features/pos/PosPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { ReceiptsPage } from '@/features/receipts/ReceiptsPage';
import { IssuesPage } from '@/features/issues/IssuesPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { UsersPage } from '@/features/users/UsersPage';
import { CreateUserPage } from '@/features/users/CreateUserPage';

const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);

// Enabled in DEV or when explicitly opted in via VITE_ENABLE_DEMO=true.
const DemoApp = isDemoEnabled
  ? lazy(() => import('@/features/demo/DemoApp').then((m) => ({ default: m.DemoApp })))
  : null;

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <LoadingState label="Đang kiểm tra phiên đăng nhập..." />
      </div>
    );
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <LoadingState label="Đang kiểm tra phiên đăng nhập..." />
      </div>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function RoleGuard({
  allowed,
  children,
}: {
  allowed: readonly UserRole[];
  children: ReactNode;
}) {
  const { profile } = useAuth();
  if (!hasAnyRole(profile?.role, allowed)) {
    return (
      <ErrorState
        title="Không có quyền truy cập"
        message="Tài khoản của bạn không có quyền mở chức năng này. Vui lòng liên hệ Quản trị viên."
      />
    );
  }
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />

      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {isDemoEnabled && DemoApp && (
        <Route
          path="/demo/*"
          element={
            <Suspense fallback={<LoadingState label="Đang mở chế độ Demo..." />}>
              <DemoApp />
            </Suspense>
          }
        />
      )}

      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={
            <Suspense fallback={<LoadingState label="Đang tải tổng quan..." />}>
              <DashboardPage />
            </Suspense>
          }
        />
        <Route
          path="pos"
          element={
            <RoleGuard allowed={['ADMIN', 'SALES']}>
              <PosPage />
            </RoleGuard>
          }
        />
        <Route
          path="orders"
          element={
            <RoleGuard allowed={['ADMIN', 'SALES']}>
              <OrdersPage />
            </RoleGuard>
          }
        />
        <Route
          path="customers"
          element={
            <RoleGuard allowed={['ADMIN', 'SALES']}>
              <CustomersPage />
            </RoleGuard>
          }
        />
        <Route
          path="cashbook"
          element={
            <RoleGuard allowed={['ADMIN', 'SALES']}>
              <CashbookPage />
            </RoleGuard>
          }
        />
        <Route path="products" element={<ProductsPage />} />
        <Route
          path="categories"
          element={
            <RoleGuard allowed={['ADMIN', 'WAREHOUSE']}>
              <CategoriesPage />
            </RoleGuard>
          }
        />
        <Route
          path="suppliers"
          element={
            <RoleGuard allowed={['ADMIN', 'WAREHOUSE']}>
              <SuppliersPage />
            </RoleGuard>
          }
        />
        <Route path="inventory" element={<InventoryPage />} />
        <Route
          path="receipts"
          element={
            <RoleGuard allowed={['ADMIN', 'WAREHOUSE']}>
              <ReceiptsPage />
            </RoleGuard>
          }
        />
        <Route
          path="issues"
          element={
            <RoleGuard allowed={['ADMIN', 'WAREHOUSE']}>
              <IssuesPage />
            </RoleGuard>
          }
        />
        <Route
          path="reports"
          element={
            <RoleGuard allowed={['ADMIN']}>
              <ReportsPage />
            </RoleGuard>
          }
        />
        <Route
          path="users"
          element={
            <RoleGuard allowed={['ADMIN']}>
              <UsersPage />
            </RoleGuard>
          }
        />
        <Route
          path="users/create"
          element={
            <RoleGuard allowed={['ADMIN']}>
              <CreateUserPage />
            </RoleGuard>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
