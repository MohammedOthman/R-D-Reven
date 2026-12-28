import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { Agreement } from './types';

export async function getAgreements(tenantId: string): Promise<Agreement[]> {
  const result = await forwardedGet<{ agreements: Agreement[] }>(`/tenants/${tenantId}/agreements`);
  return result?.agreements ?? [];
}

export async function getAgreement(
  tenantId: string,
  agreementId: string,
): Promise<Agreement | null> {
  const result = await forwardedGet<{ agreement: Agreement }>(
    `/tenants/${tenantId}/agreements/${agreementId}`,
  );
  return result?.agreement ?? null;
}
