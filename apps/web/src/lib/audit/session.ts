import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { AuditEvent } from './types';

interface AuditPage {
  events: AuditEvent[];
  nextCursor: string | null;
}

export async function getAuditEvents(tenantId: string): Promise<AuditPage> {
  const page = await forwardedGet<AuditPage>(`/tenants/${tenantId}/audit-events`);
  return page ?? { events: [], nextCursor: null };
}
