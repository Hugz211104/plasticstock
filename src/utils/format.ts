const numberFormatter = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 4,
});

const vndFormatter = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

export function formatQty(value: number): string {
  return numberFormatter.format(value);
}

export function formatVnd(value: number): string {
  return vndFormatter.format(value);
}

export function formatDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return dateTimeFormatter.format(date);
}
