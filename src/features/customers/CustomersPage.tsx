import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Banknote, Pencil, Plus, RotateCcw, Search } from 'lucide-react';
import { queryKeys, requireSupabase } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime, formatVnd } from '@/utils/format';
import type { Database } from '@/types/database.types';

type CustomerRow = Database['public']['Tables']['customers']['Row'];
type DocRow = Database['public']['Tables']['stock_documents']['Row'];
type PaymentRow = Database['public']['Tables']['payments']['Row'];

const customerSchema = z.object({
  code: z.string().trim().min(1, 'Vui lòng nhập mã khách hàng').max(32),
  name: z.string().trim().min(1, 'Vui lòng nhập tên khách hàng').max(150),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(250).optional(),
  note: z.string().trim().max(300).optional(),
});

export function CustomersPage() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<'customers' | 'receivables' | 'payments'>('customers');
  const [search, setSearch] = useState('');
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Payment collection modal
  const [payDoc, setPayDoc] = useState<DocRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNote, setPayNote] = useState('');

  // Payment reversal modal (ADMIN only)
  const [revPay, setRevPay] = useState<PaymentRow | null>(null);
  const [revReason, setRevReason] = useState('');

  const dataQuery = useQuery({
    queryKey: queryKeys.customers,
    queryFn: async () => {
      const supabase = requireSupabase();
      const [custRes, docsRes, payRes] = await Promise.all([
        supabase.from('customers').select('*').order('code', { ascending: true }),
        supabase
          .from('stock_documents')
          .select('*')
          .eq('doc_type', 'sale')
          .eq('status', 'posted')
          .in('payment_status', ['unpaid', 'partial'])
          .order('created_at', { ascending: false }),
        supabase.from('payments').select('*').order('paid_at', { ascending: false }).limit(100),
      ]);

      if (custRes.error) throw custRes.error;
      if (docsRes.error) throw docsRes.error;
      if (payRes.error) throw payRes.error;

      const custMap = new Map(custRes.data.map((c) => [c.id, c.name]));
      const debtByCustomer = new Map<string, number>();
      for (const d of docsRes.data) {
        if (d.customer_id) {
          const remain = Math.max(0, d.total_amount - d.paid_amount);
          debtByCustomer.set(d.customer_id, (debtByCustomer.get(d.customer_id) ?? 0) + remain);
        }
      }

      const reversedIds = new Set(
        payRes.data.map((p) => p.reverses_payment_id).filter((id): id is string => Boolean(id)),
      );

      return {
        customers: custRes.data,
        receivables: docsRes.data,
        payments: payRes.data,
        custMap,
        debtByCustomer,
        reversedIds,
      };
    },
  });

  const saveCustomerMutation = useMutation({
    mutationFn: async () => {
      const parsed = customerSchema.safeParse({ code, name, phone, address, note });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Thông tin khách hàng không hợp lệ.');
      }
      const supabase = requireSupabase();
      const payload = {
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        phone: parsed.data.phone || null,
        address: parsed.data.address || null,
        note: parsed.data.note || null,
      };
      if (editing) {
        const { error } = await supabase.from('customers').update(payload).eq('id', editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('customers').insert({
          ...payload,
          created_by: user?.id ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers });
      toast.success(editing ? 'Đã cập nhật khách hàng.' : 'Đã thêm khách hàng mới.');
      setCustModalOpen(false);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      setFormError(msg);
      toast.error(msg);
    },
  });

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!payDoc) return;
      const amount = Math.round(Number(payAmount));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Số tiền thu phải lớn hơn 0.');
      }
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('record_payment', {
        p_document_id: payDoc.id,
        p_amount: amount,
        p_payment_method: payMethod,
        p_idempotency_key: createIdempotencyKey(),
        p_note: payNote.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success('Đã ghi nhận thu công nợ thành công.');
      setPayDoc(null);
      setPayAmount('');
      setPayNote('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const reversePaymentMutation = useMutation({
    mutationFn: async () => {
      if (!revPay) return;
      if (revReason.trim().length < 3) throw new Error('Vui lòng nhập lý do đảo thanh toán.');
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('reverse_payment', {
        p_payment_id: revPay.id,
        p_idempotency_key: createIdempotencyKey(),
        p_reason: revReason.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers });
      toast.success('Đã đảo khoản thanh toán và cập nhật lại công nợ.');
      setRevPay(null);
      setRevReason('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = dataQuery.data?.customers ?? [];
    if (!q) return list;
    return list.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q),
    );
  }, [dataQuery.data?.customers, search]);

  const totalReceivable = useMemo(
    () => (dataQuery.data?.receivables ?? []).reduce((sum, d) => sum + Math.max(0, d.total_amount - d.paid_amount), 0),
    [dataQuery.data?.receivables],
  );

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setPhone('');
    setAddress('');
    setNote('');
    setFormError(null);
    setCustModalOpen(true);
  };

  const openEdit = (c: CustomerRow) => {
    setEditing(c);
    setCode(c.code);
    setName(c.name);
    setPhone(c.phone ?? '');
    setAddress(c.address ?? '');
    setNote(c.note ?? '');
    setFormError(null);
    setCustModalOpen(true);
  };

  const customerColumns: Column<CustomerRow>[] = [
    {
      key: 'code',
      header: 'Mã KH',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Tên khách hàng',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          {r.address && <p className="text-xs text-ink-muted">{r.address}</p>}
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Điện thoại',
      render: (r) => <span className="font-mono text-xs text-ink">{r.phone ?? '—'}</span>,
    },
    {
      key: 'debt',
      header: 'Công nợ phải thu',
      align: 'right',
      render: (r) => {
        const debt = dataQuery.data?.debtByCustomer.get(r.id) ?? 0;
        return (
          <span className={`font-mono text-xs font-semibold ${debt > 0 ? 'text-warning' : 'text-ink-muted'}`}>
            {formatVnd(debt)}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) => (
        <Button size="sm" variant="outline" onClick={() => openEdit(r)}>
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Sửa
        </Button>
      ),
    },
  ];

  const receivableColumns: Column<DocRow>[] = [
    {
      key: 'doc',
      header: 'Số đơn',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.doc_number}</span>,
    },
    {
      key: 'cust',
      header: 'Khách hàng',
      render: (r) => (
        <span className="font-medium text-ink">
          {r.customer_id ? dataQuery.data?.custMap.get(r.customer_id) ?? '—' : '—'}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Tổng đơn',
      align: 'right',
      render: (r) => <span className="font-mono text-xs">{formatVnd(r.total_amount)}</span>,
    },
    {
      key: 'paid',
      header: 'Đã thu',
      align: 'right',
      render: (r) => <span className="font-mono text-xs text-success">{formatVnd(r.paid_amount)}</span>,
    },
    {
      key: 'remain',
      header: 'Còn phải thu',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-warning">
          {formatVnd(Math.max(0, r.total_amount - r.paid_amount))}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) => (
        <Button
          size="sm"
          onClick={() => {
            setPayDoc(r);
            setPayAmount(String(Math.max(0, r.total_amount - r.paid_amount)));
            setPayMethod('cash');
            setPayNote('');
          }}
        >
          <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
          Thu nợ
        </Button>
      ),
    },
  ];

  const paymentColumns: Column<PaymentRow>[] = [
    {
      key: 'time',
      header: 'Thời gian',
      render: (r) => <span className="font-mono text-xs text-ink-muted">{formatDateTime(r.paid_at)}</span>,
    },
    {
      key: 'kind',
      header: 'Loại GD',
      render: (r) => (
        <Badge tone={r.payment_kind === 'payment' ? 'success' : 'danger'}>
          {r.payment_kind === 'payment' ? (r.direction === 'in' ? 'Thu tiền' : 'Chi tiền') : 'Hoàn / Đảo'}
        </Badge>
      ),
    },
    {
      key: 'method',
      header: 'Phương thức',
      render: (r) => <span className="text-xs text-ink">{r.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</span>,
    },
    {
      key: 'amount',
      header: 'Số tiền',
      align: 'right',
      render: (r) => (
        <span className={`font-mono text-xs font-semibold ${r.direction === 'in' ? 'text-success' : 'text-danger'}`}>
          {r.direction === 'in' ? '+' : '-'}
          {formatVnd(r.amount)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      render: (r) => {
        const alreadyReversed = dataQuery.data?.reversedIds.has(r.id);
        if (!isAdmin || r.payment_kind !== 'payment' || alreadyReversed) {
          return <span className="text-xs text-ink-muted">{alreadyReversed ? 'Đã đảo' : '—'}</span>;
        }
        return (
          <Button size="sm" variant="ghost" onClick={() => setRevPay(r)}>
            <RotateCcw className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
            Đảo
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Khách hàng & Tài chính</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Khách hàng & Công nợ</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Quản lý khách hàng thân thiết, thu công nợ theo đơn và sổ thanh toán bất biến.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Thêm khách hàng
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Tổng khách hàng</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink">{dataQuery.data?.customers.length ?? 0}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Đơn còn công nợ</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink">{dataQuery.data?.receivables.length ?? 0}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Tổng phải thu khách</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-warning">{formatVnd(totalReceivable)}</p>
        </Card>
      </div>

      <div className="flex gap-1 border-b border-border">
        {[
          { id: 'customers' as const, label: 'Danh sách khách hàng' },
          { id: 'receivables' as const, label: `Công nợ phải thu (${dataQuery.data?.receivables.length ?? 0})` },
          { id: 'payments' as const, label: 'Sổ thanh toán' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
              tab === t.id ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {dataQuery.isLoading ? (
        <LoadingState label="Đang tải dữ liệu khách hàng & công nợ..." />
      ) : dataQuery.isError ? (
        <ErrorState
          message={mapAppError(dataQuery.error).userMessage}
          onRetry={() => void dataQuery.refetch()}
        />
      ) : tab === 'customers' ? (
        <Card padding="none">
          <div className="border-b border-border p-4">
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã, tên hoặc số điện thoại..."
                className="h-10 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink"
              />
            </div>
          </div>
          <div className="p-4">
            <DataTable
              columns={customerColumns}
              rows={filteredCustomers}
              rowKey={(r) => r.id}
              emptyTitle="Chưa có khách hàng nào"
              emptyDescription="Thêm khách hàng để bán công nợ và theo dõi lịch sử mua hàng."
            />
          </div>
        </Card>
      ) : tab === 'receivables' ? (
        <Card padding="sm">
          <DataTable
            columns={receivableColumns}
            rows={dataQuery.data?.receivables ?? []}
            rowKey={(r) => r.id}
            emptyTitle="Không có công nợ tồn đọng"
            emptyDescription="Tất cả đơn bán hàng hiện đã được thanh toán đủ."
          />
        </Card>
      ) : (
        <Card padding="sm">
          <DataTable
            columns={paymentColumns}
            rows={dataQuery.data?.payments ?? []}
            rowKey={(r) => r.id}
            emptyTitle="Chưa có giao dịch thanh toán nào"
            emptyDescription="Mọi khoản thu tiền, chi trả và hoàn tiền sẽ được ghi nhận bất biến tại đây."
          />
        </Card>
      )}

      {/* Customer Modal */}
      <Modal
        open={custModalOpen}
        onClose={() => setCustModalOpen(false)}
        title={editing ? 'Chỉnh sửa khách hàng' : 'Thêm khách hàng mới'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setFormError(null);
            saveCustomerMutation.mutate();
          }}
        >
          {formError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {formError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Mã khách hàng" required placeholder="KH-001" value={code} onChange={(e) => setCode(e.target.value)} />
            <Input label="Số điện thoại" placeholder="09xx xxx xxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <Input label="Tên khách hàng / Quán ăn / Tạp hóa" required placeholder="Tạp hóa Cô Ba..." value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Địa chỉ" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Input label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCustModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={saveCustomerMutation.isPending}>
              {editing ? 'Lưu thay đổi' : 'Thêm khách hàng'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Collect Payment Modal */}
      <Modal
        open={Boolean(payDoc)}
        onClose={() => setPayDoc(null)}
        title={payDoc ? `Thu công nợ đơn ${payDoc.doc_number}` : 'Thu công nợ'}
      >
        {payDoc && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              recordPaymentMutation.mutate();
            }}
          >
            <div className="rounded-md border border-border bg-surface-muted p-3 text-xs">
              <p>
                Còn phải thu:{' '}
                <strong className="font-mono text-warning">
                  {formatVnd(Math.max(0, payDoc.total_amount - payDoc.paid_amount))}
                </strong>
              </p>
            </div>
            <Input
              label="Số tiền thu (VND)"
              type="number"
              min={1}
              max={Math.max(0, payDoc.total_amount - payDoc.paid_amount)}
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
            <Select
              label="Phương thức thanh toán"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              options={[
                { value: 'cash', label: 'Tiền mặt' },
                { value: 'bank_transfer', label: 'Chuyển khoản' },
              ]}
            />
            <Input label="Ghi chú" placeholder="Thu nợ đợt 2..." value={payNote} onChange={(e) => setPayNote(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPayDoc(null)}>
                Hủy
              </Button>
              <Button type="submit" isLoading={recordPaymentMutation.isPending}>
                Xác nhận thu tiền
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reverse Payment Modal */}
      <Modal
        open={Boolean(revPay)}
        onClose={() => setRevPay(null)}
        title="Đảo khoản thanh toán"
        description="Tạo bản ghi đảo thanh toán bất biến và cộng lại công nợ trên chứng từ liên quan."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            reversePaymentMutation.mutate();
          }}
        >
          <Input
            label="Lý do đảo thanh toán"
            required
            placeholder="Nhập nhầm số tiền thu, chuyển khoản bị hoàn..."
            value={revReason}
            onChange={(e) => setRevReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRevPay(null)}>
              Hủy
            </Button>
            <Button type="submit" variant="danger" isLoading={reversePaymentMutation.isPending}>
              Xác nhận đảo thanh toán
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
