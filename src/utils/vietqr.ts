export const VIETQR_BANKS = [
  { code: 'VCB', name: 'Vietcombank (VCB)' },
  { code: 'MB', name: 'MB Bank (MB)' },
  { code: 'TCB', name: 'Techcombank (TCB)' },
  { code: 'ACB', name: 'ACB' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'ICB', name: 'VietinBank (ICB)' },
  { code: 'VPB', name: 'VPBank (VPB)' },
  { code: 'TPB', name: 'TPBank (TPB)' },
  { code: 'STB', name: 'Sacombank (STB)' },
  { code: 'VIB', name: 'VIB' },
  { code: 'SHB', name: 'SHB' },
  { code: 'OCB', name: 'OCB' },
  { code: 'MSB', name: 'MSB' },
  { code: 'VBA', name: 'Agribank (VBA)' },
  { code: 'HDB', name: 'HDBank (HDB)' },
] as const;

export function buildVietQrUrl(params: {
  bankCode: string | null | undefined;
  accountNo: string | null | undefined;
  accountName?: string | null;
  amount: number;
  addInfo: string;
}): string | null {
  const bank = params.bankCode?.trim().toUpperCase();
  const acc = params.accountNo?.trim().replace(/\s+/g, '');
  if (!bank || !acc) return null;

  const qs = new URLSearchParams();
  if (params.amount > 0) qs.set('amount', String(Math.round(params.amount)));
  if (params.addInfo.trim()) qs.set('addInfo', params.addInfo.trim());
  if (params.accountName?.trim()) qs.set('accountName', params.accountName.trim());

  return `https://img.vietqr.io/image/${encodeURIComponent(bank)}-${encodeURIComponent(acc)}-compact2.png?${qs.toString()}`;
}
