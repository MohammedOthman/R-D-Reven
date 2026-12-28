import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { Initiative } from './types';

export async function getInitiatives(tenantId: string): Promise<Initiative[]> {
  const result = await forwardedGet<{ initiatives: Initiative[] }>(
    `/tenants/${tenantId}/initiatives`,
  );
  return result?.initiatives ?? [];
}

export async function getInitiative(
  tenantId: string,
  initiativeId: string,
): Promise<Initiative | null> {
  const result = await forwardedGet<{ initiative: Initiative }>(
    `/tenants/${tenantId}/initiatives/${initiativeId}`,
  );
  return result?.initiative ?? null;
}
