import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { CommercialRule } from './types';

export async function getCommercialRules(tenantId: string): Promise<CommercialRule[]> {
  const result = await forwardedGet<{ commercialRules: CommercialRule[] }>(
    `/tenants/${tenantId}/commercial-rules`,
  );
  return result?.commercialRules ?? [];
}

export async function getCommercialRule(
  tenantId: string,
  ruleId: string,
): Promise<CommercialRule | null> {
  const result = await forwardedGet<{ commercialRule: CommercialRule }>(
    `/tenants/${tenantId}/commercial-rules/${ruleId}`,
  );
  return result?.commercialRule ?? null;
}
