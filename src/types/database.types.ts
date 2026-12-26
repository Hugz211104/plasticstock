/**
 * Pre-codegen Database foundation types aligned with docs/database/schema-proposal.md.
 * IMPORTANT: Do NOT treat this file as generated Supabase CLI output.
 * Regenerate strictly from a real migrated database schema via:
 *   supabase gen types typescript --local > src/types/database.types.ts
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type DocumentType =
  | 'receive'
  | 'issue'
  | 'sale'
  | 'adjust'
  | 'reversal'
  | 'sale_return'
  | 'supplier_return';
export type CustomerGroup = 'retail' | 'wholesale' | 'cafe' | 'vip';
export type CashbookEntryType = 'income' | 'expense';
export type DocumentStatus = 'draft' | 'posted' | 'cancelled' | 'reversed';
export type PaymentStatus = 'not_applicable' | 'unpaid' | 'partial' | 'paid';
export type DiscountType = 'none' | 'fixed_vnd' | 'percent';
export type PaymentDirection = 'in' | 'out';
export type PaymentKind = 'payment' | 'refund' | 'reversal';
export type CounterpartyType = 'customer' | 'supplier' | 'walk_in';
export type UserRoleType = 'ADMIN' | 'SALES' | 'WAREHOUSE';

export interface Database {
  public: {
    Tables: {
      user_profiles: {
        Row: {
          id: string;
          full_name: string;
          phone: string | null;
          cccd: string | null;
          role: UserRoleType;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          phone?: string | null;
          cccd?: string | null;
          role?: UserRoleType;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          phone?: string | null;
          cccd?: string | null;
          role?: UserRoleType;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: number;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string;
          before_data: Json | null;
          after_data: Json | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          code: string;
          name: string;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          name: string;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          name?: string;
          description?: string | null;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      suppliers: {
        Row: {
          id: string;
          code: string;
          name: string;
          phone: string | null;
          address: string | null;
          note: string | null;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          name: string;
          phone?: string | null;
          address?: string | null;
          note?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          name?: string;
          phone?: string | null;
          address?: string | null;
          note?: string | null;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      customers: {
        Row: {
          id: string;
          code: string;
          name: string;
          phone: string | null;
          address: string | null;
          note: string | null;
          customer_group: CustomerGroup;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          name: string;
          phone?: string | null;
          address?: string | null;
          note?: string | null;
          customer_group?: CustomerGroup;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          name?: string;
          phone?: string | null;
          address?: string | null;
          note?: string | null;
          customer_group?: CustomerGroup;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      units: {
        Row: {
          id: string;
          code: string;
          name: string;
          is_countable: boolean;
          is_active: boolean;
        };
        Insert: {
          id?: string;
          code: string;
          name: string;
          is_countable?: boolean;
          is_active?: boolean;
        };
        Update: {
          code?: string;
          name?: string;
          is_countable?: boolean;
          is_active?: boolean;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          category_id: string | null;
          name: string;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          category_id?: string | null;
          name: string;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          category_id?: string | null;
          name?: string;
          description?: string | null;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      product_skus: {
        Row: {
          id: string;
          product_id: string;
          sku_code: string;
          name: string;
          attributes: Json;
          base_unit_id: string;
          allow_fractional: boolean;
          min_stock_level: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          sku_code: string;
          name: string;
          attributes?: Json;
          base_unit_id: string;
          allow_fractional?: boolean;
          min_stock_level?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          attributes?: Json;
          allow_fractional?: boolean;
          min_stock_level?: string;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      sku_unit_conversions: {
        Row: {
          id: string;
          sku_id: string;
          unit_id: string;
          factor_to_base: string;
          selling_price: number | null;
          wholesale_price: number | null;
          cafe_price: number | null;
          is_purchase_unit: boolean;
          is_sales_unit: boolean;
          is_active: boolean;
          updated_at: string;
        };
        Insert: {
          id?: string;
          sku_id: string;
          unit_id: string;
          factor_to_base: string;
          selling_price?: number | null;
          wholesale_price?: number | null;
          cafe_price?: number | null;
          is_purchase_unit?: boolean;
          is_sales_unit?: boolean;
          is_active?: boolean;
        };
        Update: {
          factor_to_base?: string;
          selling_price?: number | null;
          wholesale_price?: number | null;
          cafe_price?: number | null;
          is_purchase_unit?: boolean;
          is_sales_unit?: boolean;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      stock_documents: {
        Row: {
          id: string;
          doc_number: string;
          doc_type: DocumentType;
          status: DocumentStatus;
          supplier_id: string | null;
          customer_id: string | null;
          subtotal_amount: number;
          line_discount_total: number;
          total_amount: number;
          paid_amount: number;
          payment_status: PaymentStatus;
          due_date: string | null;
          note: string | null;
          reason: string | null;
          idempotency_key: string | null;
          reversed_document_id: string | null;
          parent_document_id: string | null;
          created_by: string;
          posted_by: string | null;
          posted_at: string | null;
          cancelled_by: string | null;
          cancelled_at: string | null;
          cancel_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          doc_number: string;
          doc_type: DocumentType;
          status?: DocumentStatus;
          supplier_id?: string | null;
          customer_id?: string | null;
          note?: string | null;
          reason?: string | null;
          due_date?: string | null;
          created_by: string;
        };
        Update: {
          supplier_id?: string | null;
          customer_id?: string | null;
          note?: string | null;
          reason?: string | null;
          due_date?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      stock_document_items: {
        Row: {
          id: string;
          document_id: string;
          sku_id: string;
          unit_id: string;
          entered_quantity: string;
          product_name_snapshot: string | null;
          sku_code_snapshot: string | null;
          unit_name_snapshot: string | null;
          conversion_factor_snapshot: string | null;
          base_quantity: string | null;
          unit_price_snapshot: number | null;
          discount_type: DiscountType;
          discount_value: string;
          discount_amount: number;
          line_total: number;
          unit_cost_snapshot: string | null;
          cogs_total_snapshot: number | null;
          note: string | null;
        };
        Insert: {
          id?: string;
          document_id: string;
          sku_id: string;
          unit_id: string;
          entered_quantity: string;
          unit_price_snapshot?: number | null;
          unit_cost_snapshot?: string | null;
          discount_type?: DiscountType;
          discount_value?: string;
          note?: string | null;
        };
        Update: {
          sku_id?: string;
          unit_id?: string;
          entered_quantity?: string;
          unit_price_snapshot?: number | null;
          unit_cost_snapshot?: string | null;
          discount_type?: DiscountType;
          discount_value?: string;
          note?: string | null;
        };
        Relationships: [];
      };
      inventory_balances: {
        Row: {
          sku_id: string;
          quantity_on_hand: string;
          average_unit_cost: string;
          inventory_value: number;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      inventory_ledger: {
        Row: {
          id: number;
          document_id: string;
          document_item_id: string | null;
          sku_id: string;
          movement_type: DocumentType;
          entered_unit_id: string;
          entered_quantity: string;
          conversion_factor_snapshot: string;
          quantity_delta: string;
          unit_cost_snapshot: string;
          value_delta: number;
          balance_after: string;
          average_cost_after: string;
          reverses_ledger_id: number | null;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          document_id: string | null;
          counterparty_type: CounterpartyType;
          customer_id: string | null;
          supplier_id: string | null;
          direction: PaymentDirection;
          payment_kind: PaymentKind;
          amount: number;
          payment_method: string;
          paid_at: string;
          note: string | null;
          idempotency_key: string;
          reverses_payment_id: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      store_settings: {
        Row: {
          id: number;
          store_name: string;
          phone: string | null;
          address: string | null;
          receipt_footer: string;
          bank_code: string | null;
          bank_account_no: string | null;
          bank_account_name: string | null;
          updated_at: string;
        };
        Insert: {
          id?: number;
          store_name: string;
          phone?: string | null;
          address?: string | null;
          receipt_footer?: string;
          bank_code?: string | null;
          bank_account_no?: string | null;
          bank_account_name?: string | null;
          updated_at?: string;
        };
        Update: {
          store_name?: string;
          phone?: string | null;
          address?: string | null;
          receipt_footer?: string;
          bank_code?: string | null;
          bank_account_no?: string | null;
          bank_account_name?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      cashbook_entries: {
        Row: {
          id: string;
          voucher_no: string;
          entry_type: CashbookEntryType;
          category: string;
          payment_method: string;
          amount: number;
          occurred_at: string;
          note: string | null;
          idempotency_key: string;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cash_shift_closures: {
        Row: {
          id: string;
          shift_date: string;
          opening_cash: number;
          system_cash_in: number;
          system_cash_out: number;
          expected_cash: number;
          actual_cash: number;
          difference_amount: number;
          note: string | null;
          closed_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      post_stock_document: {
        Args: {
          p_document_id: string;
          p_idempotency_key: string;
          p_initial_payment?: Json | null;
        };
        Returns: Json;
      };
      reverse_stock_document: {
        Args: {
          p_document_id: string;
          p_idempotency_key: string;
          p_reason: string;
          p_refund_payments?: boolean;
        };
        Returns: Json;
      };
      record_payment: {
        Args: {
          p_document_id: string;
          p_amount: number;
          p_payment_method: string;
          p_idempotency_key: string;
          p_note?: string | null;
        };
        Returns: Json;
      };
      reverse_payment: {
        Args: {
          p_payment_id: string;
          p_idempotency_key: string;
          p_reason: string;
        };
        Returns: Json;
      };
      cancel_draft_document: {
        Args: {
          p_document_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      reconcile_inventory: {
        Args: Record<string, never>;
        Returns: {
          sku_id: string;
          balance_qty: string;
          ledger_qty: string;
          qty_discrepancy: string;
          balance_value: number;
          ledger_value: number;
          value_discrepancy: number;
        }[];
      };
      admin_update_user_profile: {
        Args: {
          p_user_id: string;
          p_full_name: string;
          p_role: UserRoleType;
          p_is_active: boolean;
          p_phone?: string | null;
          p_cccd?: string | null;
        };
        Returns: Json;
      };
      create_sale_return: {
        Args: {
          p_source_document_id: string;
          p_items: Json;
          p_refund_method: string;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      create_supplier_return: {
        Args: {
          p_supplier_id: string;
          p_items: Json;
          p_refund_method: string;
          p_reason: string;
          p_idempotency_key: string;
          p_source_document_id?: string | null;
        };
        Returns: Json;
      };
      record_cashbook_entry: {
        Args: {
          p_entry_type: string;
          p_category: string;
          p_payment_method: string;
          p_amount: number;
          p_note: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      close_cash_shift: {
        Args: {
          p_shift_date: string;
          p_opening_cash: number;
          p_actual_cash: number;
          p_note?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
