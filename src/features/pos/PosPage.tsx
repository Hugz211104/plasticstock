import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Printer, QrCode, ReceiptText, RotateCcw, Search, ShoppingCart, Trash2, X } from 'lucide-react';
import { createAndPostStockDocument, queryKeys, requireSupabase } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { mapAppError } from '@/lib/errors';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';
import { formatDateTime, formatQty, formatVnd } from '@/utils/format';
import { buildVietQrUrl } from '@/utils/vietqr';
import { BRAND } from '@/lib/branding';
import type { CustomerGroup, Database, DiscountType } from '@/types/database.types';
import type { PosPrefillState } from '@/features/orders/OrdersPage';

type DocRow = Database['public']['Tables']['stock_documents']['Row'];

interface PosSalesUnit {
  unit_id: string;
  unit_name: string;
  factor_to_base: number;
  selling_price: number;
  wholesale_price: number | null;
  cafe_price: number | null;
}

interface PosSku {
  id: string;
  sku_code: string;
  name: string;
  base_unit_name: string;
  allow_fractional: boolean;
  stock: number;
  salesUnits: PosSalesUnit[];
}

const POS_TABS_STORAGE_KEY = 'song_nguyen_pos_tabs_v2';

const CUSTOMER_GROUP_LABEL: Record<CustomerGroup, string> = {
  retail: 'Khách lẻ',
  wholesale: 'Khách sỉ',
  cafe: 'Quán cà phê / ăn uống',
  vip: 'Đại lý VIP',
};

function resolveUnitPrice(unit: PosSalesUnit, group: CustomerGroup): number {
  if (group === 'wholesale' || group === 'vip') return unit.wholesale_price ?? unit.selling_price;
  if (group === 'cafe') return unit.cafe_price ?? unit.selling_price;
  return unit.selling_price;
}

interface CartLine {
  key: string;
  sku_id: string;
  sku_code: string;
  name: string;
  unit_id: string;
  unit_name: string;
  factor_to_base: number;
  unit_price: number;
  quantity: number;
  allow_fractional: boolean;
  discount_type: DiscountType;
  discount_value: number;
}

interface PosTab {
  id: string;
  label: string;
  cart: CartLine[];
  customerId: string;
  paymentMethod: 'cash' | 'bank_transfer';
  cashReceivedInput: string;
  paidInput: string;
  isCredit: boolean;
  note: string;
  prefillSource: string | null;
}

function createEmptyTab(index: number): PosTab {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: `Đơn ${index}`,
    cart: [],
    customerId: '',
    paymentMethod: 'cash',
    cashReceivedInput: '',
    paidInput: '',
    isCredit: false,
    note: '',
    prefillSource: null,
  };
}

interface ReceiptPreviewData {
  doc_number: string;
  created_at: string;
  customer_name: string;
  payment_method: string;
  subtotal: number;
  discount_total: number;
  total: number;
  paid_amount: number;
  cash_received?: number;
  change_due?: number;
  lines: {
    name: string;
    unit_name: string;
    quantity: number;
    unit_price: number;
    discount_amount: number;
    line_total: number;
  }[];
}

function calcLineDiscount(gross: number, type: DiscountType, value: number): number {
  if (type === 'fixed_vnd') return Math.min(gross, Math.max(0, Math.round(value)));
  if (type === 'percent') return Math.min(gross, Math.max(0, Math.round((gross * value) / 100)));
  return 0;
}

export function PosPage() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const prefillAppliedRef = useRef<string | null>(null);
  const initialPrefill = (location.state as { prefill?: PosPrefillState } | null)?.prefill ?? null;

  const [search, setSearch] = useState('');
  const [tabs, setTabs] = useState<PosTab[]>(() => {
    try {
      const raw = localStorage.getItem(POS_TABS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PosTab[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage read errors
    }
    return [createEmptyTab(1)];
  });
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0]?.id ?? '');
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0]!;

  const updateActiveTab = (updater: (tab: PosTab) => PosTab) => {
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? updater(t) : t)));
  };

  const cart = activeTab.cart;
  const setCart = (updater: CartLine[] | ((prev: CartLine[]) => CartLine[])) => {
    updateActiveTab((t) => ({
      ...t,
      cart: typeof updater === 'function' ? updater(t.cart) : updater,
    }));
  };
  const customerId = activeTab.customerId;
  const setCustomerId = (v: string) => updateActiveTab((t) => ({ ...t, customerId: v }));
  const paymentMethod = activeTab.paymentMethod;
  const setPaymentMethod = (v: 'cash' | 'bank_transfer') => updateActiveTab((t) => ({ ...t, paymentMethod: v }));
  const cashReceivedInput = activeTab.cashReceivedInput;
  const setCashReceivedInput = (v: string) => updateActiveTab((t) => ({ ...t, cashReceivedInput: v }));
  const paidInput = activeTab.paidInput;
  const setPaidInput = (v: string) => updateActiveTab((t) => ({ ...t, paidInput: v }));
  const isCredit = activeTab.isCredit;
  const setIsCredit = (v: boolean) => updateActiveTab((t) => ({ ...t, isCredit: v }));
  const note = activeTab.note;
  const setNote = (v: string) => updateActiveTab((t) => ({ ...t, note: v }));
  const prefillSource = activeTab.prefillSource;
  const setPrefillSource = (v: string | null) => updateActiveTab((t) => ({ ...t, prefillSource: v }));

  const addNewTab = () => {
    if (tabs.length >= 6) {
      toast.info('Tối đa 6 hóa đơn chờ cùng lúc.');
      return;
    }
    const next = createEmptyTab(tabs.length + 1);
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
  };

  const closeTab = (tabId: string) => {
    if (tabs.length <= 1) {
      setTabs([createEmptyTab(1)]);
      return;
    }
    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTab.id === tabId && remaining[0]) {
      setActiveTabId(remaining[0].id);
    }
  };

  const [receipt, setReceipt] = useState<ReceiptPreviewData | null>(null);
  const [reverseDoc, setReverseDoc] = useState<DocRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Auto-save all POS tabs to localStorage so switching pages or refreshing never loses orders
  useEffect(() => {
    try {
      localStorage.setItem(POS_TABS_STORAGE_KEY, JSON.stringify(tabs));
    } catch {
      // Ignore storage quota errors
    }
  }, [tabs]);

  // F2 jumps to product search; F9 triggers checkout when cart is valid
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F9') {
        e.preventDefault();
        const checkoutBtn = document.getElementById('pos-checkout-btn') as HTMLButtonElement | null;
        if (checkoutBtn && !checkoutBtn.disabled) {
          checkoutBtn.click();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const posDataQuery = useQuery({
    queryKey: ['pos-catalog'],
    queryFn: async () => {
      const supabase = requireSupabase();
      const [skusRes, convRes, unitsRes, balRes, custRes, salesRes, storeRes] = await Promise.all([
        supabase
          .from('product_skus')
          .select('id, sku_code, name, base_unit_id, allow_fractional')
          .eq('is_active', true)
          .order('sku_code'),
        supabase.from('sku_unit_conversions').select('*').eq('is_active', true).eq('is_sales_unit', true),
        supabase.from('units').select('id, name'),
        supabase.from('inventory_balances').select('sku_id, quantity_on_hand'),
        supabase.from('customers').select('id, code, name, phone, customer_group').eq('is_active', true).order('name'),
        supabase
          .from('stock_documents')
          .select('*')
          .eq('doc_type', 'sale')
          .order('created_at', { ascending: false })
          .limit(10),
        supabase.from('store_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (skusRes.error) throw skusRes.error;
      if (convRes.error) throw convRes.error;
      if (unitsRes.error) throw unitsRes.error;
      if (balRes.error) throw balRes.error;
      if (custRes.error) throw custRes.error;
      if (salesRes.error) throw salesRes.error;
      if (storeRes.error) throw storeRes.error;

      const unitMap = new Map(unitsRes.data.map((u) => [u.id, u.name]));
      const balMap = new Map(balRes.data.map((b) => [b.sku_id, Number(b.quantity_on_hand)]));
      const custMap = new Map(custRes.data.map((c) => [c.id, c.name]));

      const skus: PosSku[] = skusRes.data
        .map((s) => {
          const salesUnits: PosSalesUnit[] = convRes.data
            .filter((c) => c.sku_id === s.id && c.selling_price != null)
            .map((c) => ({
              unit_id: c.unit_id,
              unit_name: unitMap.get(c.unit_id) ?? '—',
              factor_to_base: Number(c.factor_to_base),
              selling_price: c.selling_price ?? 0,
              wholesale_price: c.wholesale_price ?? null,
              cafe_price: c.cafe_price ?? null,
            }))
            .sort((a, b) => a.factor_to_base - b.factor_to_base);

          return {
            id: s.id,
            sku_code: s.sku_code,
            name: s.name,
            base_unit_name: unitMap.get(s.base_unit_id) ?? '—',
            allow_fractional: s.allow_fractional,
            stock: balMap.get(s.id) ?? 0,
            salesUnits,
          };
        })
        .filter((s) => s.salesUnits.length > 0);

      if (initialPrefill && prefillAppliedRef.current !== initialPrefill.sourceDocNumber) {
        prefillAppliedRef.current = initialPrefill.sourceDocNumber;
        const skuMap = new Map(skus.map((s) => [s.id, s]));
        const nextCart: CartLine[] = [];
        for (const line of initialPrefill.lines) {
          const sku = skuMap.get(line.sku_id);
          const unit = sku?.salesUnits.find((u) => u.unit_id === line.unit_id) ?? sku?.salesUnits[0];
          if (!sku || !unit) continue;
          nextCart.push({
            key: `${sku.id}-${unit.unit_id}`,
            sku_id: sku.id,
            sku_code: sku.sku_code,
            name: sku.name,
            unit_id: unit.unit_id,
            unit_name: unit.unit_name,
            factor_to_base: unit.factor_to_base,
            unit_price: unit.selling_price,
            quantity: line.quantity,
            allow_fractional: sku.allow_fractional,
            discount_type: line.discount_type,
            discount_value: line.discount_value,
          });
        }
        if (nextCart.length > 0) {
          setCart(nextCart);
          setCustomerId(initialPrefill.customerId);
          setPrefillSource(initialPrefill.sourceDocNumber);
          toast.info(
            `Đã nạp ${nextCart.length} dòng từ đơn ${initialPrefill.sourceDocNumber}. Chỉnh lại số lượng rồi bấm Thanh toán.`,
          );
        }
        navigate('/pos', { replace: true, state: null });
      }

      return { skus, customers: custRes.data, custMap, recentSales: salesRes.data, store: storeRes.data };
    },
  });

  const oversellSkuIds = useMemo(() => {
    const stockMap = new Map((posDataQuery.data?.skus ?? []).map((s) => [s.id, s.stock]));
    const demandedBySku = new Map<string, number>();
    for (const line of cart) {
      const baseQty = line.quantity * (line.factor_to_base || 1);
      demandedBySku.set(line.sku_id, (demandedBySku.get(line.sku_id) ?? 0) + baseQty);
    }
    const exceeded = new Set<string>();
    for (const [skuId, demanded] of demandedBySku.entries()) {
      const available = stockMap.get(skuId) ?? 0;
      if (demanded > available + 1e-6) {
        exceeded.add(skuId);
      }
    }
    return exceeded;
  }, [cart, posDataQuery.data?.skus]);

  const hasOversell = oversellSkuIds.size > 0;

  const totals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    for (const line of cart) {
      const gross = Math.round(line.quantity * line.unit_price);
      const disc = calcLineDiscount(gross, line.discount_type, line.discount_value);
      subtotal += gross;
      discountTotal += disc;
    }
    return { subtotal, discountTotal, total: Math.max(0, subtotal - discountTotal) };
  }, [cart]);

  const effectivePaidAmount = isCredit ? Math.max(0, Math.round(Number(paidInput || '0'))) : totals.total;
  const cashReceived = cashReceivedInput ? Math.max(0, Math.round(Number(cashReceivedInput))) : 0;
  const changeDue = paymentMethod === 'cash' && !isCredit && cashReceived > 0 ? cashReceived - totals.total : null;

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('Phiên đăng nhập không hợp lệ.');
      if (cart.length === 0) throw new Error('Giỏ hàng đang trống.');
      if (effectivePaidAmount > totals.total) {
        throw new Error('Số tiền khách thanh toán không được vượt quá tổng tiền đơn hàng.');
      }
      if (effectivePaidAmount < totals.total && !customerId) {
        throw new Error('Đơn bán công nợ hoặc thanh toán một phần bắt buộc chọn khách hàng.');
      }

      const res = await createAndPostStockDocument({
        doc_type: 'sale',
        customer_id: customerId || null,
        note: prefillSource ? `${note ? `${note} · ` : ''}Lập lại từ ${prefillSource}` : note,
        created_by: user.id,
        lines: cart.map((line) => ({
          sku_id: line.sku_id,
          unit_id: line.unit_id,
          entered_quantity: line.quantity,
          discount_type: line.discount_type,
          discount_value: line.discount_value,
        })),
        initial_payment:
          effectivePaidAmount > 0 ? { amount: effectivePaidAmount, method: paymentMethod } : null,
      });

      const customerName = customerId
        ? posDataQuery.data?.custMap.get(customerId) ?? 'Khách hàng'
        : 'Khách lẻ';

      const preview: ReceiptPreviewData = {
        doc_number: res.doc_number,
        created_at: new Date().toISOString(),
        customer_name: customerName,
        payment_method: paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản',
        subtotal: totals.subtotal,
        discount_total: totals.discountTotal,
        total: totals.total,
        paid_amount: effectivePaidAmount,
        cash_received: paymentMethod === 'cash' && !isCredit && cashReceived > 0 ? cashReceived : undefined,
        change_due: changeDue != null && changeDue >= 0 ? changeDue : undefined,
        lines: cart.map((l) => {
          const gross = Math.round(l.quantity * l.unit_price);
          const disc = calcLineDiscount(gross, l.discount_type, l.discount_value);
          return {
            name: l.name,
            unit_name: l.unit_name,
            quantity: l.quantity,
            unit_price: l.unit_price,
            discount_amount: disc,
            line_total: gross - disc,
          };
        }),
      };

      return preview;
    },
    onSuccess: (preview) => {
      setReceipt(preview);
      setCart([]);
      setPrefillSource(null);
      setPaidInput('');
      setCashReceivedInput('');
      setIsCredit(false);
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      void queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success(`Đã thanh toán & ghi sổ đơn ${preview.doc_number}.`);
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const reverseMutation = useMutation({
    mutationFn: async () => {
      if (!reverseDoc) return;
      if (reverseReason.trim().length < 3) throw new Error('Vui lòng nhập lý do đảo đơn bán.');
      const supabase = requireSupabase();
      const { error } = await supabase.rpc('reverse_stock_document', {
        p_document_id: reverseDoc.id,
        p_idempotency_key: createIdempotencyKey(),
        p_reason: reverseReason.trim(),
        p_refund_payments: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] });
      void queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventoryBalances });
      toast.success('Đã đảo đơn bán, hoàn tồn kho và hoàn tiền liên quan.');
      setReverseDoc(null);
      setReverseReason('');
    },
    onError: (err) => {
      const msg = err instanceof Error && !('code' in err) ? err.message : mapAppError(err).userMessage;
      toast.error(msg);
    },
  });

  const activeCustomerGroup: CustomerGroup = useMemo(() => {
    if (!customerId) return 'retail';
    const found = posDataQuery.data?.customers.find((c) => c.id === customerId);
    return (found?.customer_group ?? 'retail') as CustomerGroup;
  }, [customerId, posDataQuery.data?.customers]);

  const handleSelectCustomer = (nextCustId: string) => {
    const found = posDataQuery.data?.customers.find((c) => c.id === nextCustId);
    const nextGroup = (found?.customer_group ?? 'retail') as CustomerGroup;
    const skus = posDataQuery.data?.skus ?? [];
    updateActiveTab((t) => ({
      ...t,
      customerId: nextCustId,
      cart: t.cart.map((line) => {
        const sku = skus.find((s) => s.id === line.sku_id);
        const u = sku?.salesUnits.find((su) => su.unit_id === line.unit_id);
        if (!u) return line;
        return { ...line, unit_price: resolveUnitPrice(u, nextGroup) };
      }),
    }));
  };

  const addToCart = (sku: PosSku, unit: PosSalesUnit) => {
    const tierPrice = resolveUnitPrice(unit, activeCustomerGroup);
    setCart((prev) => {
      const existing = prev.find((l) => l.sku_id === sku.id && l.unit_id === unit.unit_id);
      if (existing) {
        return prev.map((l) =>
          l.key === existing.key
            ? { ...l, unit_price: tierPrice, quantity: Number((l.quantity + 1).toFixed(3)) }
            : l,
        );
      }
      return [
        ...prev,
        {
          key: `${sku.id}-${unit.unit_id}`,
          sku_id: sku.id,
          sku_code: sku.sku_code,
          name: sku.name,
          unit_id: unit.unit_id,
          unit_name: unit.unit_name,
          factor_to_base: unit.factor_to_base,
          unit_price: tierPrice,
          quantity: 1,
          allow_fractional: sku.allow_fractional,
          discount_type: 'none',
          discount_value: 0,
        },
      ];
    });
  };

  const adjustLineQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.key !== key) return l;
          const nextQty = Number((l.quantity + delta).toFixed(3));
          return { ...l, quantity: nextQty };
        })
        .filter((l) => l.quantity > 0),
    );
  };

  const filteredSkus = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = posDataQuery.data?.skus ?? [];
    if (!q) return list;
    return list.filter((s) => s.sku_code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
  }, [posDataQuery.data?.skus, search]);

  if (posDataQuery.isLoading) {
    return <LoadingState label="Đang tải dữ liệu quầy bán hàng POS..." />;
  }
  if (posDataQuery.isError) {
    return (
      <ErrorState
        message={mapAppError(posDataQuery.error).userMessage}
        onRetry={() => void posDataQuery.refetch()}
      />
    );
  }

  const openReprintReceipt = async (doc: DocRow) => {
    try {
      const supabase = requireSupabase();
      const { data: items, error } = await supabase
        .from('stock_document_items')
        .select('*')
        .eq('document_id', doc.id);
      if (error) throw error;

      setReceipt({
        doc_number: doc.doc_number,
        created_at: doc.posted_at ?? doc.created_at,
        customer_name: doc.customer_id ? posDataQuery.data?.custMap.get(doc.customer_id) ?? 'Khách hàng' : 'Khách lẻ',
        payment_method: doc.payment_status === 'paid' ? 'Đã thanh toán' : doc.payment_status === 'partial' ? 'Thanh toán một phần' : 'Công nợ',
        subtotal: doc.subtotal_amount,
        discount_total: doc.line_discount_total,
        total: doc.total_amount,
        paid_amount: doc.paid_amount,
        lines: (items ?? []).map((item) => ({
          name: item.product_name_snapshot ?? '—',
          unit_name: item.unit_name_snapshot ?? '—',
          quantity: Number(item.entered_quantity),
          unit_price: item.unit_price_snapshot ?? 0,
          discount_amount: item.discount_amount,
          line_total: item.line_total,
        })),
      });
    } catch (err) {
      toast.error(mapAppError(err).userMessage);
    }
  };

  const storeName = posDataQuery.data?.store?.store_name || BRAND.name;
  const storePhone = posDataQuery.data?.store?.phone || BRAND.phone;
  const storeAddress = posDataQuery.data?.store?.address || BRAND.address;
  const storeFooter = posDataQuery.data?.store?.receipt_footer || BRAND.receiptFooter;
  const bankCode = posDataQuery.data?.store?.bank_code ?? null;
  const bankAccountNo = posDataQuery.data?.store?.bank_account_no ?? null;
  const bankAccountName = posDataQuery.data?.store?.bank_account_name ?? null;

  const liveVietQrUrl =
    paymentMethod === 'bank_transfer' && totals.total > 0
      ? buildVietQrUrl({
          bankCode,
          accountNo: bankAccountNo,
          accountName: bankAccountName,
          amount: isCredit ? effectivePaidAmount : totals.total,
          addInfo: `Thanh toan ${storeName.slice(0, 18)}`,
        })
      : null;

  const receiptVietQrUrl =
    receipt && receipt.total > 0
      ? buildVietQrUrl({
          bankCode,
          accountNo: bankAccountNo,
          accountName: bankAccountName,
          amount: receipt.total - receipt.paid_amount > 0 ? receipt.total - receipt.paid_amount : receipt.total,
          addInfo: `TT ${receipt.doc_number}`,
        })
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Bán hàng tại quầy</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">POS Bán hàng &amp; In hóa đơn 80mm</h1>
        </div>
        <Link to="/orders">
          <Button variant="outline" size="sm">
            <ReceiptText className="h-4 w-4" aria-hidden="true" />
            Xem Lịch sử đơn hàng
          </Button>
        </Link>
      </div>

      {/* Multi-tab parallel orders bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2 print:hidden">
        {tabs.map((tab) => {
          const isCurrent = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                isCurrent
                  ? 'border-primary bg-primary text-white'
                  : 'border-border-strong bg-surface text-ink hover:border-primary/50'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveTabId(tab.id)}
                className="flex items-center gap-1.5 cursor-pointer"
              >
                <span>{tab.label}</span>
                {tab.cart.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      isCurrent ? 'bg-white/20 text-white' : 'bg-primary-soft text-primary'
                    }`}
                  >
                    {tab.cart.length}
                  </span>
                )}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={`Đóng ${tab.label}`}
                  onClick={() => closeTab(tab.id)}
                  className={`rounded p-0.5 cursor-pointer ${
                    isCurrent ? 'hover:bg-white/20' : 'text-ink-muted hover:text-danger'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={addNewTab}
          className="inline-flex items-center gap-1 rounded-md border border-dashed border-border-strong bg-surface-muted px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:border-primary hover:text-primary cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Giữ thêm đơn
        </button>
        {activeCustomerGroup !== 'retail' && (
          <Badge tone="info">Đang áp dụng: Bảng giá {CUSTOMER_GROUP_LABEL[activeCustomerGroup]}</Badge>
        )}
      </div>

      {prefillSource && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-primary/30 bg-primary-soft px-4 py-2.5 text-xs text-primary print:hidden">
          <span>
            Đang lập lại đơn từ <strong className="font-mono">{prefillSource}</strong> — điều chỉnh số lượng đúng rồi bấm Thanh toán.
          </span>
          <button
            type="button"
            onClick={() => setPrefillSource(null)}
            className="font-semibold underline cursor-pointer"
          >
            Ẩn
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12 print:hidden">
        {/* Left: Product picker */}
        <div className="space-y-3 lg:col-span-7">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredSkus.length === 1) {
                  e.preventDefault();
                  const only = filteredSkus[0];
                  const firstUnit = only?.salesUnits[0];
                  const unitPrice = firstUnit ? resolveUnitPrice(firstUnit, activeCustomerGroup) : 0;
                  if (only && firstUnit && only.stock > 0 && unitPrice > 0) {
                    addToCart(only, firstUnit);
                    setSearch('');
                  } else if (only && firstUnit && unitPrice <= 0) {
                    toast.error('Sản phẩm này chưa có giá bán. Vui lòng cập nhật trong mục Sản phẩm.');
                  }
                }
              }}
              placeholder="Tìm nhanh mã SKU hoặc tên sản phẩm... (F2 tìm · Enter thêm · F9 thanh toán)"
              className="h-11 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {filteredSkus.length === 0 ? (
              <Card className="sm:col-span-2" padding="md">
                <p className="text-center text-sm text-ink-muted">
                  Chưa có sản phẩm nào phù hợp. Hãy thêm sản phẩm và giá bán trong mục Sản phẩm.
                </p>
              </Card>
            ) : (
              filteredSkus.map((sku) => {
                const largestUnit = sku.salesUnits[sku.salesUnits.length - 1];
                const bulkHint =
                  largestUnit && largestUnit.factor_to_base > 1 && sku.stock > 0
                    ? `≈ ${formatQty(Math.floor((sku.stock / largestUnit.factor_to_base) * 10) / 10)} ${largestUnit.unit_name}`
                    : null;

                return (
                  <Card key={sku.id} padding="sm" className="flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-ink-muted">{sku.sku_code}</span>
                        <div className="text-right">
                          <Badge tone={sku.stock > 0 ? 'success' : 'danger'}>
                            Tồn: {formatQty(sku.stock)} {sku.base_unit_name}
                          </Badge>
                          {bulkHint && <p className="mt-0.5 font-mono text-[10px] text-ink-muted">{bulkHint}</p>}
                        </div>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-ink">{sku.name}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {sku.salesUnits.map((u) => {
                        const unitPrice = resolveUnitPrice(u, activeCustomerGroup);
                        const missingPrice = unitPrice <= 0;
                        return (
                          <button
                            key={u.unit_id}
                            type="button"
                            disabled={sku.stock <= 0 || missingPrice}
                            title={
                              missingPrice
                                ? 'Vui lòng cấu hình giá bán trong mục Sản phẩm trước khi bán'
                                : undefined
                            }
                            onClick={() => addToCart(sku, u)}
                            className="rounded border border-border-strong bg-surface-muted px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary hover:bg-primary-soft disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <span className="font-medium text-ink">{u.unit_name}</span>{' '}
                            {missingPrice ? (
                              <span className="font-medium text-danger">Chưa đặt giá</span>
                            ) : (
                              <span className="font-mono font-semibold text-primary">
                                {formatVnd(unitPrice)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Cart & Checkout */}
        <div className="lg:col-span-5">
          <Card padding="sm" className="sticky top-20 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-ink">Giỏ hàng ({cart.length})</h2>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    setPrefillSource(null);
                  }}
                  className="text-xs font-medium text-danger hover:underline cursor-pointer"
                >
                  Xóa hết
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-muted">
                Chọn sản phẩm &amp; đơn vị (Cái / Lốc / Thùng / Kg) bên trái để thêm vào đơn.
              </p>
            ) : (
              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {cart.map((line) => {
                  const gross = Math.round(line.quantity * line.unit_price);
                  const disc = calcLineDiscount(gross, line.discount_type, line.discount_value);
                  const step = line.allow_fractional ? 0.5 : 1;
                  const isOver = oversellSkuIds.has(line.sku_id);
                  const availStock = posDataQuery.data?.skus.find((s) => s.id === line.sku_id)?.stock ?? 0;
                  return (
                    <div
                      key={line.key}
                      className={`rounded-md border p-2.5 text-xs ${
                        isOver ? 'border-danger bg-danger-soft/60' : 'border-border bg-surface-muted'
                      }`}
                    >
                      {isOver && (
                        <p className="mb-1.5 font-semibold text-danger">
                          Vượt tồn kho! Hiện còn {formatQty(availStock)} (ĐV cơ bản).
                        </p>
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium text-ink">{line.name}</p>
                          <p className="font-mono text-[11px] text-ink-muted">
                            {line.unit_name} · {formatVnd(line.unit_price)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Xóa dòng"
                          onClick={() => setCart((prev) => prev.filter((l) => l.key !== line.key))}
                          className="text-ink-muted hover:text-danger cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 grid grid-cols-12 gap-1.5">
                        <div className="col-span-5 flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Giảm số lượng"
                            onClick={() => adjustLineQty(line.key, -step)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border-strong bg-surface text-ink hover:bg-rail cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            aria-label="Số lượng"
                            type="number"
                            min={step}
                            step="any"
                            value={line.quantity}
                            onChange={(e) => {
                              const q = Math.max(0.001, Number(e.target.value) || 1);
                              setCart((prev) => prev.map((l) => (l.key === line.key ? { ...l, quantity: q } : l)));
                            }}
                            className="h-8 w-full rounded border border-border-strong bg-surface px-1.5 text-center font-mono text-xs"
                          />
                          <button
                            type="button"
                            aria-label="Tăng số lượng"
                            onClick={() => adjustLineQty(line.key, step)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border-strong bg-surface text-ink hover:bg-rail cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <select
                          aria-label="Loại chiết khấu"
                          value={line.discount_type}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((l) =>
                                l.key === line.key
                                  ? { ...l, discount_type: e.target.value as DiscountType, discount_value: 0 }
                                  : l,
                              ),
                            )
                          }
                          className="col-span-4 h-8 rounded border border-border-strong bg-surface px-1.5 text-[11px]"
                        >
                          <option value="none">Không CK</option>
                          <option value="fixed_vnd">Giảm VND</option>
                          <option value="percent">Giảm %</option>
                        </select>
                        <input
                          aria-label="Giá trị chiết khấu"
                          type="number"
                          min={0}
                          disabled={line.discount_type === 'none'}
                          value={line.discount_value}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, discount_value: Math.max(0, Number(e.target.value) || 0) } : l,
                              ),
                            )
                          }
                          className="col-span-3 h-8 rounded border border-border-strong bg-surface px-2 font-mono text-xs disabled:opacity-40"
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between font-mono text-[11px]">
                        <span className="text-ink-muted">{disc > 0 ? `CK: -${formatVnd(disc)}` : ''}</span>
                        <span className="font-semibold text-ink">{formatVnd(gross - disc)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-3 border-t border-border pt-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Khách hàng {isCredit && <span className="text-danger">*</span>}
                </label>
                <select
                  value={customerId}
                  onChange={(e) => handleSelectCustomer(e.target.value)}
                  className="mt-1 h-10 w-full rounded-md border border-border-strong bg-surface px-2.5 text-xs text-ink"
                >
                  <option value="">Khách lẻ (trả đủ ngay)</option>
                  {(posDataQuery.data?.customers ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} [{CUSTOMER_GROUP_LABEL[(c.customer_group ?? 'retail') as CustomerGroup]}]
                      {c.phone ? ` · ${c.phone}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('cash')}
                  className={`rounded-md border py-2 text-xs font-medium cursor-pointer ${
                    paymentMethod === 'cash'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-strong bg-surface text-ink'
                  }`}
                >
                  Tiền mặt
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bank_transfer')}
                  className={`rounded-md border py-2 text-xs font-medium cursor-pointer ${
                    paymentMethod === 'bank_transfer'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-strong bg-surface text-ink'
                  }`}
                >
                  Chuyển khoản
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={isCredit}
                  onChange={(e) => setIsCredit(e.target.checked)}
                  className="h-4 w-4 rounded border-border-strong"
                />
                Bán công nợ / Trả một phần (yêu cầu chọn khách hàng)
              </label>

              {isCredit ? (
                <Input
                  label="Khách thanh toán trước (VND)"
                  type="number"
                  min={0}
                  max={totals.total}
                  placeholder="0 nếu ghi nợ toàn bộ"
                  value={paidInput}
                  onChange={(e) => setPaidInput(e.target.value)}
                />
              ) : (
                paymentMethod === 'bank_transfer' && totals.total > 0 ? (
                  <div className="rounded-md border border-primary/30 bg-primary-soft/40 p-2.5 text-center text-xs">
                    {liveVietQrUrl ? (
                      <div className="space-y-1.5">
                        <p className="flex items-center justify-center gap-1 font-semibold text-primary">
                          <QrCode className="h-3.5 w-3.5" />
                          Quét VietQR chuyển khoản ({formatVnd(totals.total)})
                        </p>
                        <img
                          src={liveVietQrUrl}
                          alt="Mã VietQR chuyển khoản"
                          className="mx-auto h-44 w-44 rounded border border-border bg-white object-contain p-1"
                        />
                        <p className="font-mono text-[11px] text-ink-muted">
                          {bankCode} · {bankAccountNo} {bankAccountName ? `· ${bankAccountName}` : ''}
                        </p>
                      </div>
                    ) : (
                      <p className="text-ink-muted">
                        Chưa cấu hình tài khoản ngân hàng VietQR.{' '}
                        {isAdmin && (
                          <Link to="/users" className="font-semibold text-primary underline">
                            Cài đặt ngay →
                          </Link>
                        )}
                      </p>
                    )}
                  </div>
                ) : (
                paymentMethod === 'cash' &&
                totals.total > 0 && (
                  <div className="space-y-2 rounded-md border border-border bg-surface-muted/60 p-2.5">
                    <Input
                      label="Tiền khách đưa (VND)"
                      type="number"
                      min={0}
                      placeholder={String(totals.total)}
                      value={cashReceivedInput}
                      onChange={(e) => setCashReceivedInput(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCashReceivedInput(String(totals.total))}
                        className="rounded border border-border-strong bg-surface px-2 py-1 font-mono text-[11px] hover:border-primary cursor-pointer"
                      >
                        Đủ tiền
                      </button>
                      {[100000, 200000, 500000, 1000000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setCashReceivedInput(String(amt))}
                          className="rounded border border-border-strong bg-surface px-2 py-1 font-mono text-[11px] hover:border-primary cursor-pointer"
                        >
                          {amt / 1000}k
                        </button>
                      ))}
                    </div>
                    {changeDue != null && (
                      <div className="flex justify-between font-mono text-xs font-semibold">
                        <span className="text-ink-muted">{changeDue >= 0 ? 'Tiền thối lại:' : 'Khách đưa thiếu:'}</span>
                        <span className={changeDue >= 0 ? 'text-primary' : 'text-danger'}>
                          {formatVnd(Math.abs(changeDue))}
                        </span>
                      </div>
                    )}
                  </div>
                ))
              )}

              <div className="space-y-1 rounded-md border border-border bg-surface-muted p-3 text-xs">
                <div className="flex justify-between text-ink-muted">
                  <span>Tạm tính</span>
                  <span className="font-mono">{formatVnd(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-ink-muted">
                  <span>Chiết khấu dòng</span>
                  <span className="font-mono">-{formatVnd(totals.discountTotal)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5 text-sm font-semibold text-ink">
                  <span>Tổng thanh toán</span>
                  <span className="font-mono text-primary">{formatVnd(totals.total)}</span>
                </div>
                {isCredit && (
                  <div className="flex justify-between font-mono text-xs text-warning">
                    <span>Còn ghi nợ</span>
                    <span>{formatVnd(Math.max(0, totals.total - effectivePaidAmount))}</span>
                  </div>
                )}
              </div>

              <Button
                id="pos-checkout-btn"
                className="w-full"
                size="lg"
                disabled={cart.length === 0 || hasOversell}
                isLoading={checkoutMutation.isPending}
                onClick={() => checkoutMutation.mutate()}
              >
                {hasOversell ? 'Vui lòng giảm SL vượt tồn kho' : 'Thanh toán & Ghi sổ (F9)'}
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Recent Sales */}
      <Card padding="sm" className="print:hidden">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">10 đơn bán hàng gần nhất</h2>
          <Link to="/orders" className="text-xs font-medium text-primary hover:underline">
            Xem tất cả lịch sử đơn →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface-muted text-ink-muted">
              <tr>
                <th className="px-3 py-2">Số đơn</th>
                <th className="px-3 py-2">Khách hàng</th>
                <th className="px-3 py-2 text-right">Tổng tiền</th>
                <th className="px-3 py-2 text-right">Đã thu</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Thời gian</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(posDataQuery.data?.recentSales ?? []).map((doc) => (
                <tr key={doc.id}>
                  <td className="px-3 py-2 font-mono font-semibold text-ink">{doc.doc_number}</td>
                  <td className="px-3 py-2 text-ink">
                    {doc.customer_id ? posDataQuery.data?.custMap.get(doc.customer_id) ?? '—' : 'Khách lẻ'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{formatVnd(doc.total_amount)}</td>
                  <td className="px-3 py-2 text-right font-mono">{formatVnd(doc.paid_amount)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={doc.status === 'posted' ? 'success' : doc.status === 'reversed' ? 'danger' : 'neutral'}>
                      {doc.status === 'posted' ? 'Đã ghi sổ' : doc.status === 'reversed' ? 'Đã đảo' : doc.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 font-mono text-ink-muted">{formatDateTime(doc.created_at)}</td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => void openReprintReceipt(doc)}>
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        In lại
                      </Button>
                      {isAdmin && doc.status === 'posted' && (
                        <Button size="sm" variant="ghost" onClick={() => setReverseDoc(doc)}>
                          <RotateCcw className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                          Đảo đơn
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Dedicated 80mm print-only sheet */}
      {receipt && (
        <div className="hidden print:block print:w-[72mm] print:mx-auto font-mono text-[11px] text-black">
          <div className="border-b border-dashed border-black pb-2 text-center">
            <p className="text-sm font-bold uppercase">{storeName}</p>
            {storeAddress && <p className="text-[10px]">{storeAddress}</p>}
            {storePhone && <p className="text-[10px]">ĐT: {storePhone}</p>}
            <p className="mt-1 font-semibold">PHIẾU BÁN HÀNG {receipt.doc_number}</p>
            <p>{formatDateTime(receipt.created_at)}</p>
          </div>
          <div className="border-b border-dashed border-black py-1.5">
            <p>Khách: {receipt.customer_name}</p>
            <p>TT: {receipt.payment_method}</p>
          </div>
          <div className="space-y-1.5 border-b border-dashed border-black py-1.5">
            {receipt.lines.map((l, idx) => (
              <div key={idx}>
                <p className="font-semibold">{l.name}</p>
                <div className="flex justify-between">
                  <span>
                    {formatQty(l.quantity)} {l.unit_name} × {formatVnd(l.unit_price)}
                  </span>
                  <span>{formatVnd(l.line_total)}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1 pt-1.5">
            <div className="flex justify-between">
              <span>Tạm tính:</span>
              <span>{formatVnd(receipt.subtotal)}</span>
            </div>
            {receipt.discount_total > 0 && (
              <div className="flex justify-between">
                <span>Chiết khấu:</span>
                <span>-{formatVnd(receipt.discount_total)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs font-bold">
              <span>TỔNG CỘNG:</span>
              <span>{formatVnd(receipt.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Đã thanh toán:</span>
              <span>{formatVnd(receipt.paid_amount)}</span>
            </div>
            {receipt.cash_received != null && (
              <div className="flex justify-between">
                <span>Khách đưa:</span>
                <span>{formatVnd(receipt.cash_received)}</span>
              </div>
            )}
            {receipt.change_due != null && (
              <div className="flex justify-between">
                <span>Tiền thối lại:</span>
                <span>{formatVnd(receipt.change_due)}</span>
              </div>
            )}
            {receipt.total - receipt.paid_amount > 0 && (
              <div className="flex justify-between font-semibold">
                <span>Còn nợ:</span>
                <span>{formatVnd(receipt.total - receipt.paid_amount)}</span>
              </div>
            )}
          </div>
          {receiptVietQrUrl && (
            <div className="mt-2 border-t border-dashed border-black pt-2 text-center">
              <p className="text-[10px] font-bold">QUÉT MÃ VIETQR CHUYỂN KHOẢN</p>
              <img src={receiptVietQrUrl} alt="VietQR" className="mx-auto mt-1 h-36 w-36 object-contain" />
              <p className="text-[9px]">
                {bankCode} · {bankAccountNo}
              </p>
            </div>
          )}
          <p className="mt-3 text-center text-[10px]">{storeFooter}</p>
        </div>
      )}

      {/* 80mm Thermal Receipt Modal (screen preview; hidden when printing) */}
      <div className="print:hidden">
        <Modal
          open={Boolean(receipt)}
          onClose={() => setReceipt(null)}
          title="Hóa đơn bán hàng (Khổ in nhiệt 80mm)"
          size="sm"
        >
          {receipt && (
            <div className="space-y-4">
              <div className="mx-auto w-[302px] rounded border border-dashed border-border-strong bg-white p-4 font-mono text-[11px] text-black">
                <div className="border-b border-dashed border-black/40 pb-2 text-center">
                  <p className="text-sm font-bold uppercase">{storeName}</p>
                  {storeAddress && <p className="text-[10px]">{storeAddress}</p>}
                  {storePhone && <p className="text-[10px]">ĐT: {storePhone}</p>}
                  <p className="mt-1 font-semibold">PHIẾU BÁN HÀNG {receipt.doc_number}</p>
                  <p>{formatDateTime(receipt.created_at)}</p>
                </div>
                <div className="border-b border-dashed border-black/40 py-2">
                  <p>Khách: {receipt.customer_name}</p>
                  <p>TT: {receipt.payment_method}</p>
                </div>
                <div className="space-y-1.5 border-b border-dashed border-black/40 py-2">
                  {receipt.lines.map((l, idx) => (
                    <div key={idx}>
                      <p className="font-semibold">{l.name}</p>
                      <div className="flex justify-between">
                        <span>
                          {formatQty(l.quantity)} {l.unit_name} × {formatVnd(l.unit_price)}
                        </span>
                        <span>{formatVnd(l.line_total)}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="space-y-1 pt-2">
                  <div className="flex justify-between">
                    <span>Tạm tính:</span>
                    <span>{formatVnd(receipt.subtotal)}</span>
                  </div>
                  {receipt.discount_total > 0 && (
                    <div className="flex justify-between">
                      <span>Chiết khấu:</span>
                      <span>-{formatVnd(receipt.discount_total)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs font-bold">
                    <span>TỔNG CỘNG:</span>
                    <span>{formatVnd(receipt.total)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Đã thanh toán:</span>
                    <span>{formatVnd(receipt.paid_amount)}</span>
                  </div>
                  {receipt.cash_received != null && (
                    <div className="flex justify-between">
                      <span>Khách đưa:</span>
                      <span>{formatVnd(receipt.cash_received)}</span>
                    </div>
                  )}
                  {receipt.change_due != null && (
                    <div className="flex justify-between">
                      <span>Tiền thối lại:</span>
                      <span>{formatVnd(receipt.change_due)}</span>
                    </div>
                  )}
                  {receipt.total - receipt.paid_amount > 0 && (
                    <div className="flex justify-between font-semibold">
                      <span>Còn nợ:</span>
                      <span>{formatVnd(receipt.total - receipt.paid_amount)}</span>
                    </div>
                  )}
                </div>
                {receiptVietQrUrl && (
            <div className="mt-2 border-t border-dashed border-black pt-2 text-center">
              <p className="text-[10px] font-bold">QUÉT MÃ VIETQR CHUYỂN KHOẢN</p>
              <img src={receiptVietQrUrl} alt="VietQR" className="mx-auto mt-1 h-36 w-36 object-contain" />
              <p className="text-[9px]">
                {bankCode} · {bankAccountNo}
              </p>
            </div>
          )}
          <p className="mt-3 text-center text-[10px]">{storeFooter}</p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setReceipt(null)}>
                  Đóng
                </Button>
                <Button onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  In hóa đơn 80mm
                </Button>
              </div>
            </div>
          )}
        </Modal>

        <Modal
          open={Boolean(reverseDoc)}
          onClose={() => setReverseDoc(null)}
          title={reverseDoc ? `Đảo đơn bán ${reverseDoc.doc_number}` : 'Đảo đơn bán'}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              reverseMutation.mutate();
            }}
          >
            <Input
              label="Lý do đảo đơn"
              required
              placeholder="Khách trả lại toàn bộ hàng, lập nhầm đơn..."
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReverseDoc(null)}>
                Hủy
              </Button>
              <Button type="submit" variant="danger" isLoading={reverseMutation.isPending}>
                Xác nhận đảo đơn
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </div>
  );
}
