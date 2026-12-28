'use client';

import { apiDownload, apiFetch } from '../api/client';
import type { AuditEvent, AuditEventFilters } from './types';

function filterQuery(filters: AuditEventFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

export function listAuditEvents(tenantId: string, filters: AuditEventFilters) {
  const query = filterQuery(filters);
  return apiFetch<{ events: AuditEvent[]; nextCursor: string | null }>(
    `/tenants/${tenantId}/audit-events${query ? `?${query}` : ''}`,
  );
}

/**
 * AUD-03 / RPT-02 — the same filters the search above applies, so the export
 * always matches the current view. Fetched rather than linked to: a result too
 * large to export is refused, and that answer belongs on the page.
 */
export function downloadAuditExport(tenantId: string, filters: AuditEventFilters): Promise<Blob> {
  const query = filterQuery(filters);
  return apiDownload(`/tenants/${tenantId}/audit-events/export.csv${query ? `?${query}` : ''}`);
}
