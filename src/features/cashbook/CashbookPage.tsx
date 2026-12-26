import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Lock, Plus, Wallet } from 'lucide-react';
import { requireSupabase } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { mapAppError } from '@/lib/errors';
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

const EXPENSE_CATEGORIES = [
  { value: 'utilities', label: 'Tiền điện / nước / mạng' },
  { value: 'rent', label: 'Tiền thuê mặt bằng / kho' },
  { value: 'shipping', label: 'Tiền xăng / giao hàng / bốc xếp' },
  { value: 'salary', label: 'Lương / thưởng nhân viên' },
  { value: 'owner_advance', label: 'Chủ rút tiền / ứng tiền mặt' },
  { value: 'other_expense', label: 'Chi phí vận hành khác' },
];

const INCOME_CATEGORIES = [
  { value: 'owner_deposit', label: 'Chủ nộp thêm vốn vào két' },
  { value: 'scrap_sale', label: 'Thu bán phế liệu / vỏ thùng' },
  { value: 'other_income', label: 'Khoản thu khác ngoài bán hàng' },
];

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map((c) => [c.value, c.label]),
);

interface UnifiedCashRow {
  id: string;
  occurred_at: string;
  code: string;
  source: 'sales_payment' | 'manual_voucher';
  direction: 'in' | 'out';
  category_label: string;
  payment_method: string;
  amount: number;
  note: string | null;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function CashbookPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<'ledger' | 'closures'>('ledger');
  const [methodFilter, setMethodFilter] = useState<'all' | 'cash' | 'bank_transfer'>('all');

  // Voucher modal state
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [entryType, setEntryType] = useState<'income' | 'expense'>('expense');
  const [category, setCategory] = useState('shipping');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  // Shift closure modal state
  const [closeOpen, setCloseOpen] = useState(false);
  const [shiftDate, setShiftDate] = useState(getTodayDateString);
  const [openingCash, setOpeningCash] = useState('0');
  const [actualCash, setActualCash] = useState('');
  const [closeNote, setCloseNote] = useState('');

  const cashbookQuery = useQuery({
    queryKey: ['cashbook-all'],
    queryFn: async () => {
      const supabase = requireSupabase();
      const [payRes, cbRes, closeRes, staffRes] = await Promise.all([
        supabase.from('payments').select('*').order('paid_at', { ascending: false }).limit(200),
        supabase.from('cashbook_entries').select('*').order('occurred_at', { ascending: false }).limit(200),
        supabase.from('cash_shift_closures').select('*').order('shift_date', { ascending: false }).limit(60),
        supabase.from('user_profiles').select('id, full_name'),
      ]);

      if (payRes.error) throw payRes.error;
      if (cbRes.error) throw cbRes.error;
      if (closeRes.error) throw closeRes.error;
      if (staffRes.error) throw staffRes.error;

      const staffMap = new Map(staffRes.data.map((s) => [s.id, s.full_name]));

      const unified: UnifiedCashRow[] = [
        ...payRes.data.map((p) => ({
          id: `pay-${p.id}`,
          occurred_at: p.paid_at,
          code: p.payment_kind === 'refund' ? 'HOÀN TIỀN' : p.direction === 'in' ? 'THU ĐƠN' : 'CHI NCC',
          source: 'sales_payment' as const,
          direction: p.direction,
          category_label:
            p.counterparty_type === 'supplier'
              ? 'Thanh toán / Hoàn NCC'
              : p.payment_kind === 'refund'
                ? 'Hoàn tiền khách trả hàng'
                : 'Thu bán hàng & công nợ',
          payment_method: p.payment_method,
          amount: p.amount,
          note: p.note,
        })),
        ...cbRes.data.map((c) => ({
          id: `cb-${c.id}`,
          occurred_at: c.occurred_at,
          code: c.voucher_no,
          source: 'manual_voucher' as const,
          direction: (c.entry_type === 'income' ? 'in' : 'out') as 'in' | 'out',
          category_label: CATEGORY_LABELS[c.category] ?? c.category,
          payment_method: c.payment_method,
          amount: c.amount,
          note: c.note,
        })),
      ].sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime());

      return { unified, closures: closeRes.data, staffMap };
    },
  });

  const recordVoucherMutation = useMutation({
    mutationFn: async () => {
      const amt = Math.round(Number(amount));
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new Error('Số tiền thu/chi phải lớn hơn 0.');
      }
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('record_cashbook_entry', {
        p_entry_type: entryType,
        p_category: category,
        p_payment_method: paymentMethod,
        p_amount: amt,
        p_note: note.trim(),
        p_idempotency_key: createIdempotencyKey(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cashbook-all'] });
      toast.success(entryType === 'income' ? 'Đã lập phiếu thu ngoài bán hàng.' : 'Đã lập phiếu chi vận hành.');
      setVoucherOpen(false);
      setAmount('');
      setNote('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const closeShiftMutation = useMutation({
    mutationFn: async () => {
      const openAmt = Math.max(0, Math.round(Number(openingCash || '0')));
      const actAmt = Math.round(Number(actualCash));
      if (!Number.isFinite(actAmt) || actAmt < 0) {
        throw new Error('Vui lòng nhập số tiền mặt thực tế đếm trong két.');
      }
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('close_cash_shift', {
        p_shift_date: shiftDate,
        p_opening_cash: openAmt,
        p_actual_cash: actAmt,
        p_note: closeNote.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cashbook-all'] });
      toast.success('Đã chốt két tiền mặt cuối ngày & lưu lịch sử đối soát.');
      setCloseOpen(false);
      setActualCash('');
      setCloseNote('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const filteredRows = useMemo(() => {
    const list = cashbookQuery.data?.unified ?? [];
    if (methodFilter === 'all') return list;
    return list.filter((r) => r.payment_method === methodFilter);
  }, [cashbookQuery.data?.unified, methodFilter]);

  const kpis = useMemo(() => {
    const today = getTodayDateString();
    let cashInToday = 0;
    let cashOutToday = 0;
    let bankInToday = 0;
    let bankOutToday = 0;
    for (const r of cashbookQuery.data?.unified ?? []) {
      const d = r.occurred_at.slice(0, 10);
      if (d !== today) continue;
      if (r.payment_method === 'cash') {
        if (r.direction === 'in') cashInToday += r.amount;
        else cashOutToday += r.amount;
      } else {
        if (r.direction === 'in') bankInToday += r.amount;
        else bankOutToday += r.amount;
      }
    }
    return {
      cashInToday,
      cashOutToday,
      cashNetToday: cashInToday - cashOutToday,
      bankNetToday: bankInToday - bankOutToday,
    };
  }, [cashbookQuery.data?.unified]);

  const ledgerColumns: Column<UnifiedCashRow>[] = [
    {
      key: 'time',
      header: 'Thời gian',
      render: (r) => <span className="font-mono text-xs text-ink-muted">{formatDateTime(r.occurred_at)}</span>,
    },
    {
      key: 'code',
      header: 'Chứng từ',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <Badge tone={r.direction === 'in' ? 'success' : 'danger'}>
            {r.direction === 'in' ? 'Thu' : 'Chi'}
          </Badge>
          <span className="font-mono text-xs font-semibold text-ink">{r.code}</span>
        </div>
      ),
    },
    {
      key: 'cat',
      header: 'Hạng mục & Ghi chú',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-ink">{r.category_label}</p>
          {r.note && <p className="text-[11px] text-ink-muted">{r.note}</p>}
        </div>
      ),
    },
    {
      key: 'method',
      header: 'Quỹ',
      render: (r) => (
        <Badge tone={r.payment_method === 'cash' ? 'neutral' : 'info'}>
          {r.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
        </Badge>
      ),
    },
    {
      key: 'amount',
      header: 'Số tiền',
      align: 'right',
      render: (r) => (
        <span className={`font-mono text-xs font-semibold ${r.direction === 'in' ? 'text-primary' : 'text-danger'}`}>
          {r.direction === 'in' ? '+' : '-'}
          {formatVnd(r.amount)}
        </span>
      ),
    },
  ];

  const openVoucherModal = (type: 'income' | 'expense') => {
    setEntryType(type);
    setCategory(type === 'expense' ? 'shipping' : 'owner_deposit');
    setPaymentMethod('cash');
    setAmount('');
    setNote('');
    setVoucherOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Quản lý dòng tiền</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Sổ quỹ Thu – Chi &amp; Chốt két</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Tổng hợp tiền bán hàng, chi phí vận hành (điện, xăng, lương, ứng tiền) và đối soát két tiền mặt cuối ngày.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => openVoucherModal('income')}>
            <ArrowDownLeft className="h-4 w-4 text-primary" aria-hidden="true" />
            Lập phiếu thu
          </Button>
          <Button variant="outline" onClick={() => openVoucherModal('expense')}>
            <ArrowUpRight className="h-4 w-4 text-danger" aria-hidden="true" />
            Lập phiếu chi
          </Button>
          <Button onClick={() => setCloseOpen(true)}>
            <Lock className="h-4 w-4" aria-hidden="true" />
            Chốt két cuối ngày
          </Button>
        </div>
      </div>

      {/* Today KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Thu tiền mặt hôm nay</p>
          <p className="mt-1 font-mono text-xl font-semibold text-primary">+{formatVnd(kpis.cashInToday)}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Chi tiền mặt hôm nay</p>
          <p className="mt-1 font-mono text-xl font-semibold text-danger">-{formatVnd(kpis.cashOutToday)}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Tồn ròng tiền mặt hôm nay</p>
          <p className="mt-1 font-mono text-xl font-semibold text-ink">{formatVnd(kpis.cashNetToday)}</p>
        </Card>
        <Card padding="sm">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">Chuyển khoản ròng hôm nay</p>
          <p className="mt-1 font-mono text-xl font-semibold text-ink">{formatVnd(kpis.bankNetToday)}</p>
        </Card>
      </div>

      <div className="flex items-center justify-between border-b border-border">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`border-b-2 px-4 py-2 text-sm font-medium cursor-pointer ${
              tab === 'ledger' ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            Sổ dòng tiền ({filteredRows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('closures')}
            className={`border-b-2 px-4 py-2 text-sm font-medium cursor-pointer ${
              tab === 'closures' ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            Lịch sử chốt két ({cashbookQuery.data?.closures.length ?? 0})
          </button>
        </div>
        {tab === 'ledger' && (
          <div className="flex gap-1 pb-1.5 text-xs">
            {([['all', 'Tất cả'], ['cash', 'Tiền mặt'], ['bank_transfer', 'Chuyển khoản']] as const).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMethodFilter(k)}
                className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                  methodFilter === k ? 'bg-primary text-white' : 'bg-surface-muted text-ink-muted hover:text-ink'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>

      {cashbookQuery.isLoading ? (
        <LoadingState label="Đang tải sổ quỹ tiền mặt..." />
      ) : cashbookQuery.isError ? (
        <ErrorState message={mapAppError(cashbookQuery.error).userMessage} onRetry={() => void cashbookQuery.refetch()} />
      ) : tab === 'ledger' ? (
        <Card padding="sm">
          <DataTable
            columns={ledgerColumns}
            rows={filteredRows}
            rowKey={(r) => r.id}
            emptyTitle="Chưa có giao dịch thu chi nào"
            emptyDescription="Phiếu thu bán hàng và phiếu thu/chi ngoài bán hàng sẽ xuất hiện tại đây."
          />
        </Card>
      ) : (
        <Card padding="sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface-muted text-ink-muted">
                <tr>
                  <th className="px-3 py-2">Ngày chốt</th>
                  <th className="px-3 py-2 text-right">Đầu ca</th>
                  <th className="px-3 py-2 text-right">Thu / Chi TM</th>
                  <th className="px-3 py-2 text-right">Lý thuyết</th>
                  <th className="px-3 py-2 text-right">Thực đếm</th>
                  <th className="px-3 py-2 text-right">Chênh lệch</th>
                  <th className="px-3 py-2">Người chốt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(cashbookQuery.data?.closures ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-ink-muted">
                      Chưa có biên bản chốt két nào. Bấm <strong>Chốt két cuối ngày</strong> để đối soát ca đầu tiên.
                    </td>
                  </tr>
                ) : (
                  (cashbookQuery.data?.closures ?? []).map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-mono font-semibold text-ink">{c.shift_date}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatVnd(c.opening_cash)}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        <span className="text-primary">+{formatVnd(c.system_cash_in)}</span> /{' '}
                        <span className="text-danger">-{formatVnd(c.system_cash_out)}</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{formatVnd(c.expected_cash)}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{formatVnd(c.actual_cash)}</td>
                      <td
                        className={`px-3 py-2 text-right font-mono font-semibold ${
                          c.difference_amount === 0
                            ? 'text-success'
                            : c.difference_amount > 0
                              ? 'text-primary'
                              : 'text-danger'
                        }`}
                      >
                        {c.difference_amount > 0 ? '+' : ''}
                        {formatVnd(c.difference_amount)}
                      </td>
                      <td className="px-3 py-2 text-ink-muted">
                        <p>{cashbookQuery.data?.staffMap.get(c.closed_by) ?? '—'}</p>
                        {c.note && <p className="text-[11px]">{c.note}</p>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Manual Income/Expense Voucher Modal */}
      <Modal
        open={voucherOpen}
        onClose={() => setVoucherOpen(false)}
        title={entryType === 'income' ? 'Lập phiếu thu ngoài bán hàng' : 'Lập phiếu chi vận hành'}
        description="Phiếu được ghi bất biến vào sổ quỹ và nhật ký kiểm toán."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            recordVoucherMutation.mutate();
          }}
        >
          <Select
            label="Hạng mục"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={entryType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Số tiền (VND)"
              type="number"
              min={1}
              required
              placeholder="150000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <Select
              label="Nguồn tiền"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'bank_transfer')}
              options={[
                { value: 'cash', label: 'Tiền mặt tại két' },
                { value: 'bank_transfer', label: 'Chuyển khoản ngân hàng' },
              ]}
            />
          </div>
          <Input
            label="Nội dung / Ghi chú chi tiết"
            placeholder="Trả tiền xăng giao hàng đường 23/10..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setVoucherOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={recordVoucherMutation.isPending}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Lưu phiếu {entryType === 'income' ? 'thu' : 'chi'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* End-of-Day Cash Shift Closure Modal */}
      <Modal
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        title="Chốt két tiền mặt cuối ngày"
        description="Hệ thống tự tổng hợp toàn bộ thu/chi tiền mặt trong ngày để so với tiền đếm thực tế."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            closeShiftMutation.mutate();
          }}
        >
          <div className="rounded-md border border-border bg-surface-muted p-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-ink">
              <Wallet className="h-4 w-4 text-primary" />
              Tiền mặt hệ thống hôm nay: Thu +{formatVnd(kpis.cashInToday)} · Chi -{formatVnd(kpis.cashOutToday)}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Ngày chốt ca" type="date" required value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} />
            <Input
              label="Tiền mặt đầu ca (VND)"
              type="number"
              min={0}
              required
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
            />
          </div>
          <Input
            label="Tiền mặt thực tế đếm trong két (VND)"
            type="number"
            min={0}
            required
            placeholder="Nhập số tiền đếm được..."
            value={actualCash}
            onChange={(e) => setActualCash(e.target.value)}
          />
          <Input
            label="Ghi chú bàn giao / giải trình chênh lệch"
            placeholder="Khớp két, đã giao chủ cửa hàng..."
            value={closeNote}
            onChange={(e) => setCloseNote(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCloseOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={closeShiftMutation.isPending}>
              Xác nhận chốt két
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
