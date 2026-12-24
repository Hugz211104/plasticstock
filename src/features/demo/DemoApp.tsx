import { Navigate, Route, Routes } from 'react-router';
import { DemoProvider } from '@/features/demo/DemoProvider';
import { DemoLayout } from '@/features/demo/DemoLayout';
import { DemoDashboardPage } from '@/features/demo/DemoDashboardPage';
import { DemoProductsPage } from '@/features/demo/DemoProductsPage';
import { DemoPosPage } from '@/features/demo/DemoPosPage';
import { DemoInventoryPage } from '@/features/demo/DemoInventoryPage';
import { DemoReportsPage } from '@/features/demo/DemoReportsPage';

export function DemoApp() {
  return (
    <DemoProvider>
      <Routes>
        <Route element={<DemoLayout />}>
          <Route index element={<DemoDashboardPage />} />
          <Route path="products" element={<DemoProductsPage />} />
          <Route path="pos" element={<DemoPosPage />} />
          <Route path="inventory" element={<DemoInventoryPage />} />
          <Route path="reports" element={<DemoReportsPage />} />
          <Route path="*" element={<Navigate to="/demo" replace />} />
        </Route>
      </Routes>
    </DemoProvider>
  );
}
