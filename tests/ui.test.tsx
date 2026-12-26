import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '@/app/providers/authContext';
import * as supabaseMod from '@/lib/supabase';
import { LoginPage } from '@/features/auth/LoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';

afterEach(() => {
  cleanup();
});

function renderWithAuth(ui: React.ReactNode, overrides: Partial<AuthContextValue> = {}) {
  const value: AuthContextValue = {
    status: 'unauthenticated',
    user: null,
    profile: null,
    sessionNotice: null,
    configIssues: [],
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshUser: vi.fn().mockResolvedValue(undefined),
    clearSessionNotice: vi.fn(),
    ...overrides,
  };

  return {
    ...render(
      <MemoryRouter>
        <AuthContext.Provider value={value}>{ui}</AuthContext.Provider>
      </MemoryRouter>,
    ),
    auth: value,
  };
}

describe('LoginPage', () => {
  it('validates email and password in Vietnamese via Zod v4 before calling signIn', async () => {
    const user = userEvent.setup();
    const signIn = vi.fn().mockResolvedValue({ ok: true });

    renderWithAuth(<LoginPage />, { signIn });

    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(signIn).not.toHaveBeenCalled();
    expect(await screen.findByText(/email hợp lệ/i)).toBeInTheDocument();
    expect(screen.getByText(/ít nhất 6 ký tự/i)).toBeInTheDocument();
  });

  it('shows unconfigured Supabase warning and disables submit when env vars are missing', () => {
    renderWithAuth(<LoginPage />, {
      status: 'unconfigured',
      configIssues: ['Thiếu VITE_SUPABASE_ANON_KEY.'],
    });

    expect(screen.getByText(/Chưa cấu hình kết nối Supabase/i)).toBeInTheDocument();
    expect(screen.getByText(/Thiếu VITE_SUPABASE_ANON_KEY/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đăng nhập' })).toBeDisabled();
  });
});

describe('DashboardPage', () => {
  it('shows honest error state instead of mock statistics when Supabase is not configured', async () => {
    const spy = vi.spyOn(supabaseMod, 'getSupabaseClient').mockReturnValue(null);
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    try {
      renderWithAuth(
        <QueryClientProvider client={qc}>
          <DashboardPage />
        </QueryClientProvider>,
        {
          status: 'authenticated',
          profile: {
            id: 'u-1',
            full_name: 'Chủ cửa hàng',
            role: 'ADMIN',
            is_active: true,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        },
      );

      expect(await screen.findByRole('alert')).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('DataTable', () => {
  interface SampleRow {
    id: string;
    sku: string;
    qty: number;
  }

  const columns: readonly DataTableColumn<SampleRow>[] = [
    { key: 'sku', header: 'Mã hàng', render: (r) => r.sku },
    { key: 'qty', header: 'Tồn kho', align: 'right', render: (r) => r.qty },
  ];

  it('renders loading, error, empty, and row states', () => {
    const { rerender } = render(
      <DataTable columns={columns} data={[]} getRowKey={(r) => r.id} isLoading />,
    );
    expect(screen.getByRole('status', { name: /Đang tải bảng dữ liệu/i })).toBeInTheDocument();

    rerender(
      <DataTable
        columns={columns}
        data={[]}
        getRowKey={(r) => r.id}
        errorMessage="Lỗi kết nối"
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Lỗi kết nối');

    rerender(
      <DataTable
        columns={columns}
        data={[{ id: '1', sku: 'PVC-21', qty: 42 }]}
        getRowKey={(r) => r.id}
      />,
    );
    expect(screen.getAllByText('PVC-21').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('42').length).toBeGreaterThanOrEqual(1);
  });
});
