'use client';

import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Upload, Download, ArrowLeft } from 'lucide-react';
import {
  PageHeader,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Button,
  StepChips,
  FormField,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  StatusBadge,
  DataTable,
  type DataTableColumn,
  useToast,
} from '@revn/ui';
import { useRouter } from '@/src/i18n/navigation';
import {
  uploadImportFile,
  setImportMapping,
  updateImportRow,
  commitImport,
} from '@/src/lib/imports/client';
import { ConfirmDialog } from '@/src/components/ConfirmDialog';
import { FormError } from '@/src/components/FormError';
import { describeApiError } from '@/src/lib/api/translate-error';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { useTablePaging } from '@/src/lib/table-paging';
import {
  IMPORT_TARGET_FIELDS,
  canForceRow,
  isForcedRow,
  type ImportBatch,
  type ImportFieldMapping,
  type ImportRow,
  type ImportRowDisposition,
  type ImportTargetField,
} from '@/src/lib/imports/types';

const NONE = '__none__';
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? '/api';

type Step = 'upload' | 'mapping' | 'preview' | 'results';

const DISPOSITION_TONE: Record<
  ImportRowDisposition,
  'neutral' | 'accent' | 'positive' | 'caution' | 'alert'
> = {
  PENDING: 'neutral',
  CREATE: 'positive',
  UPDATE: 'accent',
  SKIP: 'caution',
  REJECT: 'alert',
};

export function ImportWizard({ tenantId }: { tenantId: string }) {
  const t = useTranslations('partnerships.import');
  const locale = useLocale();
  const format = useFormatter();
  const apiErrorMessage = useApiErrorMessage();
  const paging = useTablePaging();
  const router = useRouter();
  const { toast } = useToast();

  const [step, setStep] = useState<Step>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [mapping, setMapping] = useState<Record<ImportTargetField, string>>(
    Object.fromEntries(IMPORT_TARGET_FIELDS.map((f) => [f, NONE])) as Record<
      ImportTargetField,
      string
    >,
  );
  const [busy, setBusy] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingCommit, setConfirmingCommit] = useState(false);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFile(e.target.files?.[0] ?? null);
  };

  const handleUpload = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { batch: uploaded } = await uploadImportFile(tenantId, file);
      setBatch(uploaded);
      // Best-effort default mapping: an exact (case-insensitive) header match to a target field name.
      const auto: Record<ImportTargetField, string> = { ...mapping };
      for (const field of IMPORT_TARGET_FIELDS) {
        const match = uploaded.columnHeaders.find((h) => h.toLowerCase() === field.toLowerCase());
        if (match) auto[field] = match;
      }
      setMapping(auto);
      setStep('mapping');
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  const handleMappingSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!batch) return;
    setBusy(true);
    setError(null);
    try {
      const payload: ImportFieldMapping = {};
      for (const field of IMPORT_TARGET_FIELDS) {
        if (mapping[field] !== NONE) payload[field] = mapping[field];
      }
      const { batch: mapped } = await setImportMapping(tenantId, batch.id, {
        version: batch.version,
        mapping: payload,
      });
      setBatch(mapped);
      setStep('preview');
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  const handleForceCreate = async (row: ImportRow) => {
    if (!batch) return;
    setBusy(true);
    setBusyRowId(row.id);
    try {
      const { batch: updated } = await updateImportRow(
        tenantId,
        batch.id,
        row.id,
        !row.forceCreate,
      );
      setBatch(updated);
    } catch (err) {
      toast({
        title: t('genericErrorTitle'),
        description: apiErrorMessage(err, t('genericError')),
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    const { batch: committed } = await commitImport(tenantId, batch!.id);
    setBatch(committed);
    setStep('results');
  };

  const backToMapping = () => {
    setError(null);
    setStep('mapping');
  };

  const partnerName = (row: ImportRow) => {
    const column = batch?.fieldMapping?.legalName;
    return (
      (column && row.rawData[column]?.trim()) ||
      t('preview.rowFallback', { number: format.number(row.rowNumber) })
    );
  };

  const rowReason = (row: ImportRow) =>
    describeApiError(
      {
        message: row.matchReason ?? row.rejectReason ?? '—',
        reason: row.reasonCode ?? undefined,
        params: row.reasonParams ?? undefined,
      },
      locale,
    ) ?? '—';

  // The batch counts rows as the file was read. A skipped row the reader chose
  // to add anyway will be added, so count it there.
  const forced = batch?.rows.filter(isForcedRow).length ?? 0;
  const toCreate = (batch?.createdCount ?? 0) + forced;

  const steps = [
    { id: 'upload', label: t('steps.upload') },
    { id: 'mapping', label: t('steps.mapping') },
    { id: 'preview', label: t('steps.preview') },
    { id: 'results', label: t('steps.results') },
  ];
  const completedStepIds = steps
    .slice(
      0,
      steps.findIndex((s) => s.id === step),
    )
    .map((s) => s.id);

  const rejectedHref = batch
    ? `${API_URL}/tenants/${tenantId}/imports/${batch.id}/rejected.csv`
    : undefined;

  const columns: DataTableColumn<ImportRow>[] = batch
    ? [
        {
          key: 'rowNumber',
          header: t('preview.rowHeader'),
          render: (r) => format.number(r.rowNumber),
        },
        {
          key: 'summary',
          header: t('preview.valueHeader'),
          render: partnerName,
        },
        {
          key: 'disposition',
          header: t('preview.dispositionHeader'),
          render: (r) => {
            const disposition = isForcedRow(r) ? 'CREATE' : r.disposition;
            return (
              <StatusBadge
                label={t(`preview.disposition.${disposition}`)}
                tone={DISPOSITION_TONE[disposition]}
              />
            );
          },
        },
        {
          key: 'reason',
          header: t('preview.reasonHeader'),
          render: rowReason,
        },
        {
          key: 'actions',
          header: '',
          align: 'end' as const,
          render: (r) =>
            canForceRow(r) ? (
              <Button
                variant="ghost"
                size="sm"
                loading={busy && busyRowId === r.id}
                disabled={busy}
                onClick={() => handleForceCreate(r)}
              >
                {r.forceCreate ? t('preview.undoForceButton') : t('preview.forceCreateButton')}
              </Button>
            ) : null,
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        description={t('description')}
        actions={
          <Button variant="ghost" onClick={() => router.push('/partnerships')} className="gap-1.5">
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t('backButton')}
          </Button>
        }
      />

      <StepChips steps={steps} currentStepId={step} completedStepIds={completedStepIds} />

      <FormError message={error} />

      {step === 'upload' && (
        <Card>
          <CardHeader>
            <CardTitle>{t('upload.title')}</CardTitle>
            <CardDescription>{t('upload.description')}</CardDescription>
          </CardHeader>
          <form onSubmit={handleUpload}>
            <CardContent>
              <FormField id="import-file" label={t('upload.fileLabel')} hint={t('upload.fileHint')}>
                <input
                  id="import-file"
                  type="file"
                  accept=".csv,.tsv,text/csv,text/tab-separated-values"
                  onChange={handleFileChange}
                  className="font-body text-ink file:bg-canvas file:text-ink w-full rounded-md border border-[var(--border-default)] px-3 py-2 text-sm file:me-3 file:rounded-md file:border file:border-[var(--border-default)] file:px-3 file:py-1.5"
                />
              </FormField>
            </CardContent>
            <CardFooter className="justify-end">
              <Button type="submit" disabled={!file} loading={busy} className="gap-1.5">
                <Upload className="size-4" aria-hidden="true" />
                {busy ? t('upload.uploading') : t('upload.uploadButton')}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      {step === 'mapping' && batch && (
        <Card>
          <CardHeader>
            <CardTitle>{t('mapping.title')}</CardTitle>
            <CardDescription>{t('mapping.description', { count: batch.rowCount })}</CardDescription>
          </CardHeader>
          <form onSubmit={handleMappingSubmit}>
            <CardContent className="grid grid-cols-2 gap-4">
              {IMPORT_TARGET_FIELDS.map((field) => (
                <FormField
                  key={field}
                  id={`mapping-${field}`}
                  label={t(`mapping.fields.${field}`) + (field === 'legalName' ? ' *' : '')}
                >
                  <Select
                    value={mapping[field]}
                    onValueChange={(value) => setMapping((m) => ({ ...m, [field]: value }))}
                  >
                    <SelectTrigger id={`mapping-${field}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t('mapping.notMappedOption')}</SelectItem>
                      {batch.columnHeaders.map((h) => (
                        <SelectItem key={h} value={h}>
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              ))}
              <p className="text-muted-body col-span-2 text-sm">{t('updateNote')}</p>
            </CardContent>
            <CardFooter className="justify-end">
              <Button type="submit" disabled={mapping.legalName === NONE} loading={busy}>
                {busy ? t('mapping.saving') : t('mapping.continueButton')}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      {step === 'preview' && batch && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-3">
            <StatusBadge label={t('preview.summary.create', { count: toCreate })} tone="positive" />
            <StatusBadge
              label={t('preview.summary.update', { count: batch.updatedCount })}
              tone="accent"
            />
            <StatusBadge
              label={t('preview.summary.skip', { count: batch.skippedCount - forced })}
              tone="caution"
            />
            <StatusBadge
              label={t('preview.summary.reject', { count: batch.rejectedCount })}
              tone="alert"
            />
          </div>

          <DataTable
            columns={columns}
            data={batch.rows}
            getRowId={(r) => r.id}
            emptyTitle={t('preview.emptyTitle')}
            {...paging}
          />

          {batch.updatedCount > 0 && <p className="text-muted-body text-sm">{t('updateNote')}</p>}

          <div className="flex items-center justify-between">
            {batch.rejectedCount > 0 && rejectedHref ? (
              <a
                href={rejectedHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
              >
                <Download className="size-4" aria-hidden="true" />
                {t('preview.downloadRejectedLink')}
              </a>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button variant="ghost" disabled={busy} onClick={backToMapping} className="gap-1.5">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                {t('preview.backToMapping')}
              </Button>
              <Button onClick={() => setConfirmingCommit(true)} disabled={busy}>
                {t('preview.commitButton')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === 'results' && batch && (
        <Card>
          <CardHeader>
            <CardTitle>{t('results.title')}</CardTitle>
            <CardDescription>{t('results.description')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <StatusBadge
              label={t('results.summary.create', { count: batch.createdCount })}
              tone="positive"
            />
            <StatusBadge
              label={t('results.summary.update', { count: batch.updatedCount })}
              tone="accent"
            />
            <StatusBadge
              label={t('results.summary.skip', { count: batch.skippedCount })}
              tone="caution"
            />
            <StatusBadge
              label={t('results.summary.reject', { count: batch.rejectedCount })}
              tone="alert"
            />
          </CardContent>
          <CardFooter className="justify-between">
            {batch.rejectedCount > 0 && rejectedHref ? (
              <a
                href={rejectedHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
              >
                <Download className="size-4" aria-hidden="true" />
                {t('preview.downloadRejectedLink')}
              </a>
            ) : (
              <span />
            )}
            <Button onClick={() => router.push('/partnerships')}>{t('results.doneButton')}</Button>
          </CardFooter>
        </Card>
      )}

      {confirmingCommit && batch && (
        <ConfirmDialog
          title={t('commitConfirm.title')}
          description={t('commitConfirm.description', {
            create: toCreate,
            update: batch.updatedCount,
          })}
          confirmLabel={t('commitConfirm.confirm')}
          destructive={false}
          onConfirm={handleCommit}
          onClose={() => setConfirmingCommit(false)}
        />
      )}
    </div>
  );
}
