export type ImportBatchStatus = 'UPLOADED' | 'MAPPED' | 'COMMITTED';

export type ImportRowDisposition = 'PENDING' | 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT';

/** One property per target field in `apps/api/.../imports/imports.constants.ts` — kept in sync by hand. */
export const IMPORT_TARGET_FIELDS = [
  'legalName',
  'displayName',
  'segment',
  'domains',
  'motion',
  'objective',
  'cadence',
  'ownerEmail',
  'sponsorEmail',
] as const;

export type ImportTargetField = (typeof IMPORT_TARGET_FIELDS)[number];

export type ImportFieldMapping = Partial<Record<ImportTargetField, string>>;

export interface ImportRow {
  id: string;
  rowNumber: number;
  rawData: Record<string, string>;
  disposition: ImportRowDisposition;
  matchReason: string | null;
  rejectReason: string | null;
  /** The same reason as an id with its params, for translation. See `describeApiError`. */
  reasonCode: string | null;
  reasonParams: Record<string, string | number> | null;
  matchedPartnerId: string | null;
  forceCreate: boolean;
  committedPartnerId: string | null;
  committedPartnershipId: string | null;
}

/**
 * A row skipped because it resembles an existing partner can be added anyway.
 * One skipped because its name repeats in the file cannot: legal names are unique.
 */
export const canForceRow = (row: ImportRow) => row.disposition === 'SKIP' && !!row.matchedPartnerId;

export const isForcedRow = (row: ImportRow) => canForceRow(row) && row.forceCreate;

export interface ImportBatch {
  id: string;
  fileName: string;
  rowCount: number;
  columnHeaders: string[];
  fieldMapping: ImportFieldMapping | null;
  status: ImportBatchStatus;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  rejectedCount: number;
  version: number;
  createdAt: string;
  committedAt: string | null;
  rows: ImportRow[];
}
