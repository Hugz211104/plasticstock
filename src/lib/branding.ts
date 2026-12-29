export function getStoreInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /[A-Za-zÀ-ỹ0-9]/.test(w));
  const first = words[0];
  const second = words[1];
  if (!first) return 'PS';
  if (!second) return first.slice(0, 2).toUpperCase();
  return `${first[0] ?? ''}${second[0] ?? ''}`.toUpperCase();
}

export function slugifyFilename(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'plastistock';
}

function readEnv(key: string, fallback = ''): string {
  const value = (import.meta.env as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

const brandName = readEnv('VITE_BRAND_NAME', 'PlastiStock');

export const BRAND = {
  name: brandName,
  shortCode: readEnv('VITE_BRAND_SHORT', getStoreInitials(brandName)),
  tagline: readEnv('VITE_BRAND_TAGLINE', 'Quản lý kho & bán hàng'),
  headline: readEnv(
    'VITE_BRAND_HEADLINE',
    'Hệ thống quản lý tồn kho, bán sỉ lẻ POS & công nợ chính xác.',
  ),
  address: readEnv('VITE_BRAND_ADDRESS', ''),
  phone: readEnv('VITE_BRAND_PHONE', ''),
  emailPlaceholder: readEnv('VITE_BRAND_EMAIL_PLACEHOLDER', 'banhang@cuahang.vn'),
  receiptFooter: readEnv('VITE_BRAND_RECEIPT_FOOTER', 'Cảm ơn quý khách — Hẹn gặp lại!'),
  filePrefix: readEnv('VITE_BRAND_FILE_PREFIX', slugifyFilename(brandName)),
} as const;
