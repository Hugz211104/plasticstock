import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/common/DataTable';

export interface ModulePlaceholderProps {
  title: string;
  description: string;
  phaseLabel?: string;
  columns: ReadonlyArray<DataTableColumn<Record<string, never>>>;
  emptyTitle: string;
  emptyDescription: string;
  plannedNotes: readonly string[];
}

export function ModulePlaceholder({
  title,
  description,
  phaseLabel = 'Đang chuẩn bị dữ liệu (Giai đoạn 2)',
  columns,
  emptyTitle,
  emptyDescription,
  plannedNotes,
}: ModulePlaceholderProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
          <p className="mt-1 text-sm text-ink-muted">{description}</p>
        </div>
        <Badge tone="info">{phaseLabel}</Badge>
      </div>

      <DataTable
        columns={columns}
        data={[]}
        getRowKey={() => ''}
        caption={title}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
      />

      <Card>
        <CardHeader
          title="Phạm vi triển khai tiếp theo"
          description="Các yêu cầu nghiệp vụ đã được chốt trước khi kết nối bảng dữ liệu PostgreSQL."
        />
        <CardContent>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-muted">
            {plannedNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
