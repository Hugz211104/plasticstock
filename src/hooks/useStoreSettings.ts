import { useQuery } from '@tanstack/react-query';
import { queryKeys, requireSupabase } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import { BRAND, getStoreInitials } from '@/lib/branding';
import type { Database } from '@/types/database.types';

type StoreSettingsRow = Database['public']['Tables']['store_settings']['Row'];

export interface StoreSettingsView {
  storeName: string;
  storeShortCode: string;
  storePhone: string;
  storeAddress: string;
  receiptFooter: string;
  bankCode: string | null;
  bankAccountNo: string | null;
  bankAccountName: string | null;
  raw: StoreSettingsRow | null;
}

export function useStoreSettings(): StoreSettingsView {
  const { status } = useAuth();

  const query = useQuery({
    queryKey: queryKeys.storeSettings,
    enabled: status === 'authenticated',
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from('store_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const raw = query.data ?? null;
  const storeName = raw?.store_name?.trim() || BRAND.name;

  return {
    storeName,
    storeShortCode: raw?.store_name?.trim() ? getStoreInitials(raw.store_name) : BRAND.shortCode,
    storePhone: raw?.phone?.trim() || BRAND.phone,
    storeAddress: raw?.address?.trim() || BRAND.address,
    receiptFooter: raw?.receipt_footer?.trim() || BRAND.receiptFooter,
    bankCode: raw?.bank_code ?? null,
    bankAccountNo: raw?.bank_account_no ?? null,
    bankAccountName: raw?.bank_account_name ?? null,
    raw,
  };
}
