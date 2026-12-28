import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ToastProvider } from '@revn/ui';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import { ImportWizard } from '@/app/[locale]/(app)/partnerships/import/ImportWizard';
import { ApiError } from '@/src/lib/api/error';
import { ARABIC_API_ERRORS } from '@/src/lib/api/translate-error';
import type { ImportBatch, ImportRow } from '@/src/lib/imports/types';

const uploadImportFile = vi.fn();
const setImportMapping = vi.fn();
const updateImportRow = vi.fn();
const commitImport = vi.fn();

vi.mock('@/src/lib/imports/client', () => ({
  uploadImportFile: (...args: unknown[]) => uploadImportFile(...args),
  setImportMapping: (...args: unknown[]) => setImportMapping(...args),
  updateImportRow: (...args: unknown[]) => updateImportRow(...args),
  commitImport: (...args: unknown[]) => commitImport(...args),
}));
vi.mock('@/src/i18n/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const row = (rowNumber: number, name: string, extra: Partial<ImportRow> = {}) =>
  ({
    id: `r${rowNumber}`,
    rowNumber,
    rawData: { legalName: name },
    disposition: 'CREATE',
    matchReason: null,
    rejectReason: null,
    reasonCode: null,
    reasonParams: null,
    matchedPartnerId: null,
    forceCreate: false,
    ...extra,
  }) as ImportRow;

const resembles = row(2, 'Beta', {
  disposition: 'SKIP',
  matchedPartnerId: 'p1',
  matchReason: 'Shares a domain with "Alpha".',
  reasonCode: 'portfolio.testDomain',
  reasonParams: { partner: 'Alpha' },
});
const repeated = row(3, 'Gamma', {
  disposition: 'SKIP',
  matchReason: 'This name is already in row 1.',
  reasonCode: 'portfolio.testUntranslated',
});

const batch = (extra: Partial<ImportBatch> = {}): ImportBatch => ({
  id: 'b',
  fileName: 'partners.csv',
  rowCount: 4,
  columnHeaders: ['legalName'],
  fieldMapping: { legalName: 'legalName' },
  status: 'MAPPED',
  createdCount: 1,
  updatedCount: 1,
  skippedCount: 2,
  rejectedCount: 0,
  version: 2,
  createdAt: '2026-12-28T00:00:00Z',
  committedAt: null,
  rows: [row(1, 'Gamma'), resembles, repeated, row(4, 'Alpha', { disposition: 'UPDATE' })],
  ...extra,
});

const toPreview = async (locale: 'en' | 'ar' = 'en') => {
  const words = locale === 'ar' ? ar.partnerships.import : en.partnerships.import;
  uploadImportFile.mockResolvedValue({ batch: batch({ status: 'UPLOADED', version: 1 }) });
  setImportMapping.mockResolvedValue({ batch: batch() });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en}>
      <ToastProvider>
        <ImportWizard tenantId="t" />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
  fireEvent.change(screen.getByLabelText(words.upload.fileLabel), {
    target: { files: [new File(['legalName\nx'], 'partners.csv', { type: 'text/csv' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: words.upload.uploadButton }));
  fireEvent.click(await screen.findByRole('button', { name: words.mapping.continueButton }));
  await screen.findByRole('button', { name: words.preview.commitButton });
};
const inRow = (name: string) => within(screen.getByText(name).closest('tr')!);

beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
  delete ARABIC_API_ERRORS['portfolio.testDomain'];
});

describe('import preview', () => {
  it('lets only rows that can be forced be created anyway', async () => {
    await toPreview();
    expect(inRow('Beta').getByRole('button', { name: 'Create anyway' })).toBeEnabled();
    const repeatedRow = screen.getByText('This name is already in row 1.').closest('tr')!;
    expect(within(repeatedRow).queryByRole('button')).toBeNull();
  });

  it('counts a forced row as one to add, here and in the confirmation', async () => {
    await toPreview();
    expect(screen.getByText('1 to add')).toBeInTheDocument();
    expect(screen.getByText('2 to skip')).toBeInTheDocument();
    updateImportRow.mockResolvedValue({
      batch: batch({ rows: [row(1, 'Gamma'), { ...resembles, forceCreate: true }, repeated] }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create anyway' }));
    expect(await screen.findByText('2 to add')).toBeInTheDocument();
    expect(screen.getByText('1 to skip')).toBeInTheDocument();
    expect(inRow('Beta').getByText('Add')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Import these partners' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      "2 partners will be added and 1 will be updated. You can't undo this.",
    );
  });

  it('gives reasons in Arabic, and never an English sentence', async () => {
    ARABIC_API_ERRORS['portfolio.testDomain'] = 'يشترك في نطاق مع «{partner}».';
    await toPreview('ar');
    expect(inRow('Beta').getByText('يشترك في نطاق مع «Alpha».')).toBeInTheDocument();
    expect(screen.queryByText(/already in row/)).toBeNull();
  });

  it('goes back to the columns and checks again with the current version', async () => {
    await toPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Back to columns' }));
    expect(screen.getByText(/every matched column with a value replaces/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(setImportMapping).toHaveBeenCalledTimes(2));
    expect(setImportMapping.mock.calls[1]![2]).toMatchObject({ version: 2 });
  });
});

describe('import result', () => {
  it('asks first, then says what happened rather than what will', async () => {
    await toPreview();
    commitImport.mockResolvedValue({
      batch: batch({ status: 'COMMITTED', createdCount: 2, skippedCount: 1 }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import these partners' }));
    expect(commitImport).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog', { name: 'Import these partners?' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Import these partners' }));
    expect(await screen.findByText('2 partners added')).toBeInTheDocument();
    expect(screen.getByText('1 partner updated')).toBeInTheDocument();
    expect(screen.getByText('1 row skipped')).toBeInTheDocument();
    expect(screen.queryByText(/to add/)).toBeNull();
  });

  it('keeps the preview when the import is refused, and says why', async () => {
    await toPreview();
    commitImport.mockRejectedValue(
      new ApiError({
        code: 'CONFLICT',
        message: 'The columns changed. Check the preview again.',
        reason: 'portfolio.testChanged',
        correlation_id: 'c',
        retryable: false,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Import these partners' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Import these partners' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('The columns changed.');
  });
});

describe('Arabic counts', () => {
  const plurals = (value: unknown, path = ''): [string, string][] =>
    typeof value === 'string'
      ? value.includes(', plural,')
        ? [[path, value]]
        : []
      : Object.entries(value as object).flatMap(([key, child]) => plurals(child, `${path}.${key}`));

  it('cover every Arabic plural form', () => {
    const { partnerships, agreements, commercialRules, audit, administration } = ar;
    const found = plurals({ partnerships, agreements, commercialRules, audit, administration });
    expect(found.length).toBeGreaterThan(0);
    for (const [path, value] of found) {
      const counts = value.split(', plural,').length - 1;
      for (const form of ['zero', 'one', 'two', 'few', 'many', 'other']) {
        expect(value.split(`${form} {`).length - 1, `${path} ${form}`).toBe(counts);
      }
    }
  });
});
