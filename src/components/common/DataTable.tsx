import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { TableSkeleton } from '@/components/common/LoadingState';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  render: (row: T) => ReactNode;
  hideOnMobileCard?: boolean;
}

export type Column<T> = DataTableColumn<T>;

export interface DataTableProps<T> {
  columns: ReadonlyArray<DataTableColumn<T>>;
  data?: ReadonlyArray<T>;
  rows?: ReadonlyArray<T>;
  getRowKey?: (row: T) => string;
  rowKey?: (row: T) => string;
  isLoading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  caption?: string;
}

export function DataTable<T>({
  columns,
  data,
  rows,
  getRowKey,
  rowKey,
  isLoading = false,
  errorMessage = null,
  onRetry,
  emptyTitle = 'Chưa có dữ liệu',
  emptyDescription = 'Dữ liệu sẽ hiển thị tại đây sau khi kết nối cơ sở dữ liệu và phát sinh bản ghi.',
  emptyAction,
  caption,
}: DataTableProps<T>) {
  const items = data ?? rows ?? [];
  const resolveKey = getRowKey ?? rowKey ?? ((_row: T, index: number) => String(index));
  if (isLoading) {
    return (
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <TableSkeleton rows={4} columns={Math.min(columns.length, 5)} />
      </div>
    );
  }

  if (errorMessage) {
    return <ErrorState message={errorMessage} onRetry={onRetry} />;
  }

  if (items.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      {/* Desktop ledger table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="border-b border-border bg-rail text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    'px-4 py-2.5 whitespace-nowrap',
                    col.align === 'right' && 'text-right',
                    col.align === 'center' && 'text-center',
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((row, idx) => (
              <tr key={resolveKey(row, idx)} className="hover:bg-canvas transition-colors duration-100">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-4 py-3 text-ink',
                      col.align === 'right' && 'text-right tabular-nums',
                      col.align === 'center' && 'text-center',
                    )}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked ledger cards */}
      <div className="divide-y divide-border md:hidden">
        {items.map((row, idx) => (
          <div key={resolveKey(row, idx)} className="space-y-2 p-4">
            {columns
              .filter((col) => !col.hideOnMobileCard)
              .map((col) => (
                <div key={col.key} className="flex items-start justify-between gap-3 text-sm">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    {col.header}
                  </span>
                  <span className={cn('text-right text-ink', col.align === 'right' && 'tabular-nums')}>
                    {col.render(row)}
                  </span>
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
