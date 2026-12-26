import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, DiscountType, DocumentType } from '@/types/database.types';
import { getSupabaseClient } from '@/lib/supabase';
import { createIdempotencyKey, generateDocumentNumber } from '@/lib/idempotency';

export function requireSupabase(): SupabaseClient<Database> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Chưa cấu hình kết nối Supabase (.env.local).');
  }
  return client;
}

export const queryKeys = {
  categories: ['categories'] as const,
  units: ['units'] as const,
  suppliers: ['suppliers'] as const,
  customers: ['customers'] as const,
  products: ['products'] as const,
  skus: ['skus'] as const,
  inventoryBalances: ['inventory-balances'] as const,
  inventoryLedger: ['inventory-ledger'] as const,
  documents: (docType?: DocumentType | 'all') => ['stock-documents', docType ?? 'all'] as const,
  documentItems: (documentId: string) => ['stock-document-items', documentId] as const,
  payments: ['payments'] as const,
  dashboard: ['dashboard'] as const,
  reports: ['reports'] as const,
  users: ['user-profiles'] as const,
  auditLogs: ['audit-logs'] as const,
  storeSettings: ['store-settings'] as const,
};

export interface DraftLineInput {
  sku_id: string;
  unit_id: string;
  entered_quantity: number;
  unit_price_snapshot?: number | null;
  unit_cost_snapshot?: number | null;
  discount_type?: DiscountType;
  discount_value?: number;
  note?: string | null;
}

export interface CreateAndPostDocumentInput {
  doc_type: Exclude<DocumentType, 'reversal' | 'sale_return' | 'supplier_return'>;
  supplier_id?: string | null;
  customer_id?: string | null;
  due_date?: string | null;
  note?: string | null;
  reason?: string | null;
  created_by: string;
  lines: DraftLineInput[];
  initial_payment?: {
    amount: number;
    method: string;
  } | null;
}

const DOC_PREFIX: Record<Exclude<DocumentType, 'reversal' | 'sale_return' | 'supplier_return'>, 'PN' | 'PX' | 'BH' | 'KK'> = {
  receive: 'PN',
  issue: 'PX',
  sale: 'BH',
  adjust: 'KK',
};

/**
 * Creates a draft stock document + line items, then atomically posts it via
 * `post_stock_document` RPC (which locks balances, snapshots prices/WAC, updates
 * inventory_balances, appends inventory_ledger, records initial payment, and writes audit_logs).
 */
export async function createAndPostStockDocument(input: CreateAndPostDocumentInput) {
  const supabase = requireSupabase();
  const docNumber = generateDocumentNumber(DOC_PREFIX[input.doc_type]);

  const { data: doc, error: docError } = await supabase
    .from('stock_documents')
    .insert({
      doc_number: docNumber,
      doc_type: input.doc_type,
      status: 'draft',
      supplier_id: input.supplier_id ?? null,
      customer_id: input.customer_id ?? null,
      due_date: input.due_date ?? null,
      note: input.note?.trim() || null,
      reason: input.reason?.trim() || null,
      created_by: input.created_by,
    })
    .select('id, doc_number')
    .single();

  if (docError || !doc) {
    throw docError ?? new Error('Không thể tạo phiếu nháp.');
  }

  const itemPayload = input.lines.map((line) => ({
    document_id: doc.id,
    sku_id: line.sku_id,
    unit_id: line.unit_id,
    entered_quantity: String(line.entered_quantity),
    unit_price_snapshot: line.unit_price_snapshot ?? null,
    unit_cost_snapshot: line.unit_cost_snapshot != null ? String(line.unit_cost_snapshot) : null,
    discount_type: line.discount_type ?? 'none',
    discount_value: String(line.discount_value ?? 0),
    note: line.note?.trim() || null,
  }));

  const { error: itemsError } = await supabase.from('stock_document_items').insert(itemPayload);
  if (itemsError) {
    // Clean up orphaned draft if inserting items fails
    await supabase.rpc('cancel_draft_document', {
      p_document_id: doc.id,
      p_reason: 'Tự động hủy do lỗi thêm dòng hàng hóa',
    });
    throw itemsError;
  }

  const { data: postResult, error: postError } = await supabase.rpc('post_stock_document', {
    p_document_id: doc.id,
    p_idempotency_key: createIdempotencyKey(),
    p_initial_payment: input.initial_payment
      ? { amount: input.initial_payment.amount, method: input.initial_payment.method }
      : null,
  });

  if (postError) {
    // Cancel draft so it does not stay dangling if posting fails (e.g. insufficient stock)
    await supabase.rpc('cancel_draft_document', {
      p_document_id: doc.id,
      p_reason: 'Tự động hủy do ghi sổ không thành công',
    });
    throw postError;
  }

  return {
    document_id: doc.id,
    doc_number: doc.doc_number,
    postResult,
  };
}
