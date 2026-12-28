'use client';

import { useWorkspaceDate, useWorkspaceTimezone } from '@/src/components/WorkspaceFormat';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import {
  PageHeader,
  FilterBar,
  DataTable,
  type DataTableColumn,
  Button,
  FormField,
  Input,
  DateInput,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@revn/ui';
import { FormError } from '@/src/components/FormError';
import { saveFile } from '@/src/lib/save-file';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { listAuditEvents, downloadAuditExport } from '@/src/lib/audit/client';
import { dayRange } from '@/src/lib/audit/day-range';
import { useMemberLabel } from '@/src/lib/members/use-member-label';
import type { MembershipRole } from '@/src/lib/tenant/types';
import type { MemberSummary } from '@/src/lib/members/types';
import type { AuditEvent, AuditEventFilters } from '@/src/lib/audit/types';

const NONE = '__none__';
const EMPTY_FILTERS: AuditEventFilters = {};

export function AuditContent({
  tenantId,
  initialEvents,
  initialNextCursor,
  members,
  currentRole,
}: {
  tenantId: string;
  initialEvents: AuditEvent[];
  initialNextCursor: string | null;
  members: MemberSummary[];
  currentRole: MembershipRole;
}) {
  const formatDate = useWorkspaceDate();
  const locale = useLocale();
  const t = useTranslations('audit');
  const timezone = useWorkspaceTimezone();
  const apiErrorMessage = useApiErrorMessage();
  const memberLabel = useMemberLabel();
  // What is typed in the form, and what the table on screen was searched with.
  // Paging and exporting must follow the second, or they mix two searches.
  const [filters, setFilters] = useState<AuditEventFilters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<AuditEventFilters>(EMPTY_FILTERS);
  const [events, setEvents] = useState(initialEvents);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditEvent | null>(null);

  const memberName = (userId: string | null) => {
    const member = members.find((m) => m.id === userId);
    return member ? memberLabel(member) : '—';
  };

  const search = async (draft: AuditEventFilters) => {
    setLoading(true);
    setError(null);
    try {
      const next = { ...draft, ...dayRange(draft, timezone) };
      const result = await listAuditEvents(tenantId, next);
      setApplied(next);
      setEvents(result.events);
      setNextCursor(result.nextCursor);
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoading(true);
    setError(null);
    try {
      const result = await listAuditEvents(tenantId, { ...applied, cursor: nextCursor });
      setEvents((prev) => [...prev, ...result.events]);
      setNextCursor(result.nextCursor);
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      saveFile(await downloadAuditExport(tenantId, applied), 'audit-events.csv');
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setExporting(false);
    }
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    void search(EMPTY_FILTERS);
  };

  // An event written by a newer or older version may have no name here yet.
  const actionLabel = (action: string) =>
    t.has(`actions.${action}`) ? t(`actions.${action}`) : action;
  const recordLabel = (type: string) => (t.has(`records.${type}`) ? t(`records.${type}`) : type);
  const byLabel = (options: Record<string, string>) =>
    Object.entries(options).sort(([, one], [, other]) => one.localeCompare(other, locale));
  const actionOptions = byLabel(t.raw('actions') as Record<string, string>);
  const recordOptions = byLabel(t.raw('records') as Record<string, string>);

  const columns: DataTableColumn<AuditEvent>[] = [
    {
      key: 'createdAt',
      header: t('timeHeader'),
      render: (e) => formatDate(e.createdAt, true),
    },
    {
      key: 'actor',
      header: t('actorHeader'),
      render: (e) => memberName(e.actorId),
    },
    {
      key: 'action',
      header: t('actionHeader'),
      render: (e) => actionLabel(e.action),
    },
    {
      key: 'object',
      header: t('objectHeader'),
      render: (e) => <span className="text-muted-body text-xs">{recordLabel(e.objectType)}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} description={t('description')} />

      {currentRole === 'MANAGER' || currentRole === 'REVIEWER' ? (
        <p className="text-muted-body text-sm">{t('scopedNotice')}</p>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void search(filters);
        }}
      >
        <FilterBar
          filters={
            <>
              <FormField id="audit-object-type" label={t('objectTypeLabel')}>
                <Select
                  value={filters.objectType ?? NONE}
                  onValueChange={(value) =>
                    setFilters((f) => ({ ...f, objectType: value === NONE ? undefined : value }))
                  }
                >
                  <SelectTrigger id="audit-object-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t('anyRecordOption')}</SelectItem>
                    {recordOptions.map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="audit-object-id" label={t('objectIdLabel')}>
                <Input
                  id="audit-object-id"
                  value={filters.objectId ?? ''}
                  onChange={(e) => setFilters((f) => ({ ...f, objectId: e.target.value }))}
                />
              </FormField>
              <FormField id="audit-action" label={t('actionLabel')}>
                <Select
                  value={filters.action ?? NONE}
                  onValueChange={(value) =>
                    setFilters((f) => ({ ...f, action: value === NONE ? undefined : value }))
                  }
                >
                  <SelectTrigger id="audit-action">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t('anyActionOption')}</SelectItem>
                    {actionOptions.map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="audit-actor" label={t('actorHeader')}>
                <Select
                  value={filters.actorId ?? NONE}
                  onValueChange={(value) =>
                    setFilters((f) => ({ ...f, actorId: value === NONE ? undefined : value }))
                  }
                >
                  <SelectTrigger id="audit-actor">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t('anyActorOption')}</SelectItem>
                    {members.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {memberLabel(m)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="audit-from" label={t('fromLabel')}>
                <DateInput
                  id="audit-from"
                  value={filters.from ?? ''}
                  onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
                />
              </FormField>
              <FormField id="audit-to" label={t('toLabel')}>
                <DateInput
                  id="audit-to"
                  value={filters.to ?? ''}
                  onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
                />
              </FormField>
              <FormField id="audit-correlation" label={t('correlationLabel')}>
                <Input
                  id="audit-correlation"
                  value={filters.correlationId ?? ''}
                  onChange={(e) => setFilters((f) => ({ ...f, correlationId: e.target.value }))}
                />
              </FormField>
            </>
          }
          actions={
            <>
              <Button
                type="button"
                variant="link"
                loading={exporting}
                onClick={exportCsv}
                className="gap-1.5"
              >
                <Download className="size-4" aria-hidden="true" />
                {exporting ? t('exporting') : t('exportButton')}
              </Button>
              <Button type="button" variant="ghost" onClick={clearFilters}>
                {t('clearFilters')}
              </Button>
              <Button type="submit" loading={loading}>
                {t('search')}
              </Button>
            </>
          }
        />
      </form>

      <FormError message={error} />

      <DataTable
        columns={columns}
        data={events}
        getRowId={(e) => e.id}
        onRowClick={(e) => setSelected(e)}
        emptyTitle={t('emptyTitle')}
        emptyDescription={t('emptyDescription')}
      />

      {nextCursor && (
        <div className="flex justify-center">
          <Button variant="secondary" loading={loading} onClick={loadMore}>
            {t('loadMore')}
          </Button>
        </div>
      )}

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent closeLabel={t('close')}>
          {selected && (
            <div className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>{actionLabel(selected.action)}</DialogTitle>
                <DialogDescription>
                  {recordLabel(selected.objectType)} · <bdi>{selected.objectId}</bdi>
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-muted-body text-xs tracking-[var(--tracking-label)] uppercase">
                    {t('actorHeader')}
                  </p>
                  <p className="text-ink">{memberName(selected.actorId)}</p>
                </div>
                <div>
                  <p className="text-muted-body text-xs tracking-[var(--tracking-label)] uppercase">
                    {t('timeHeader')}
                  </p>
                  <p className="text-ink">{formatDate(selected.createdAt, true)}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-muted-body text-xs tracking-[var(--tracking-label)] uppercase">
                    {t('correlationLabel')}
                  </p>
                  <p className="text-ink font-mono text-xs">{selected.correlationId}</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-muted-body mb-1 text-xs font-medium tracking-[var(--tracking-label)] uppercase">
                    {t('beforeLabel')}
                  </p>
                  <pre
                    dir="ltr"
                    className="bg-canvas max-h-64 overflow-auto rounded-md border border-[var(--border-default)] p-2 text-left text-xs"
                  >
                    {selected.before ? JSON.stringify(selected.before, null, 2) : t('noneOption')}
                  </pre>
                </div>
                <div>
                  <p className="text-muted-body mb-1 text-xs font-medium tracking-[var(--tracking-label)] uppercase">
                    {t('afterLabel')}
                  </p>
                  <pre
                    dir="ltr"
                    className="bg-canvas max-h-64 overflow-auto rounded-md border border-[var(--border-default)] p-2 text-left text-xs"
                  >
                    {selected.after ? JSON.stringify(selected.after, null, 2) : t('noneOption')}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
