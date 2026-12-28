'use client';

import { useState, type ReactNode } from 'react';
import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useUiLabels } from '../UiLabels';
import { Button } from '../Button';
import { TableSkeleton } from '../LoadingState';
import { EmptyState } from '../EmptyState';
import { ErrorState } from '../ErrorState';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  align?: 'start' | 'end' | 'center';
  width?: string;
  sortable?: boolean;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  getRowId: (row: T) => string;
  isLoading?: boolean;
  errorMessage?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onRowClick?: (row: T) => void;
  sortKey?: string;
  sortDirection?: 'asc' | 'desc';
  onSortChange?: (key: string) => void;
  className?: string;
  /** Rows shown at first, and added each time. All of them when omitted. */
  pageSize?: number;
  showMoreLabel?: (remaining: number) => string;
}

const alignClass: Record<NonNullable<DataTableColumn<unknown>['align']>, string> = {
  start: 'text-start',
  end: 'text-end',
  center: 'text-center',
};

function cellContent<T>(column: DataTableColumn<T>, row: T): ReactNode {
  if (column.render) return column.render(row);
  return <bdi>{String((row as Record<string, unknown>)[column.key] ?? '—')}</bdi>;
}

export function DataTable<T>({
  columns,
  data,
  getRowId,
  isLoading,
  errorMessage,
  emptyTitle,
  emptyDescription,
  emptyAction,
  onRowClick,
  sortKey,
  sortDirection,
  onSortChange,
  className,
  pageSize,
  showMoreLabel,
}: DataTableProps<T>) {
  const labels = useUiLabels();
  const [visible, setVisible] = useState(pageSize ?? Infinity);
  const remaining = Math.max(0, data.length - visible);

  if (errorMessage) {
    return <ErrorState description={errorMessage} />;
  }

  return (
    <div
      data-slot="datatable"
      className={cn(
        'bg-card overflow-x-auto rounded-lg border border-[var(--border-default)]',
        className,
      )}
    >
      <table className="font-body w-full border-collapse text-sm">
        <thead>
          <tr className="bg-canvas/60 border-b border-[var(--border-default)]">
            {columns.map((column) => {
              const isSorted = sortKey === column.key;
              const SortIcon = !isSorted
                ? ChevronsUpDown
                : sortDirection === 'asc'
                  ? ChevronUp
                  : ChevronDown;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    column.sortable
                      ? isSorted
                        ? sortDirection === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                      : undefined
                  }
                  style={column.width ? { width: column.width } : undefined}
                  className={cn(
                    'text-muted-body px-4 py-3 text-[13px] font-semibold whitespace-nowrap',
                    alignClass[column.align ?? 'start'],
                  )}
                >
                  {column.sortable && onSortChange ? (
                    <button
                      type="button"
                      onClick={() => onSortChange(column.key)}
                      className="hover:text-ink inline-flex min-h-11 items-center gap-1 rounded-sm focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:outline-none"
                    >
                      {column.header}
                      <SortIcon className="size-3.5" aria-hidden="true" />
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <tr>
              <td colSpan={columns.length} className="p-4">
                <TableSkeleton columns={columns.length} />
              </td>
            </tr>
          ) : data.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>
                <EmptyState
                  title={emptyTitle ?? labels.noRecords}
                  description={emptyDescription}
                  action={emptyAction}
                  className="border-0"
                />
              </td>
            </tr>
          ) : (
            data.slice(0, visible).map((row) => (
              <tr
                key={getRowId(row)}
                onClick={
                  onRowClick
                    ? (event) => {
                        if (
                          !(event.target as HTMLElement).closest('a,button,input,select,textarea')
                        )
                          onRowClick(row);
                      }
                    : undefined
                }
                className={cn(
                  'border-b border-[var(--border-subtle)] transition-colors last:border-0',
                  onRowClick && 'hover:bg-canvas cursor-pointer',
                )}
              >
                {columns.map((column, columnIndex) => (
                  <td
                    key={column.key}
                    className={cn(
                      'text-ink px-4 py-3.5 align-middle',
                      alignClass[column.align ?? 'start'],
                    )}
                  >
                    {onRowClick && columnIndex === 0 ? (
                      <button
                        type="button"
                        onClick={() => onRowClick(row)}
                        className="text-accent-deep min-h-11 w-full rounded-sm text-start font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:outline-none"
                      >
                        {cellContent(column, row)}
                      </button>
                    ) : (
                      cellContent(column, row)
                    )}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {!isLoading && remaining > 0 && (
        <div className="flex justify-center border-t border-[var(--border-subtle)] p-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setVisible((shown) => shown + (pageSize ?? remaining))}
          >
            {(showMoreLabel ?? labels.showMore)(remaining)}
          </Button>
        </div>
      )}
    </div>
  );
}
