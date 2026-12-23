import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { Outcome } from './types';

export async function getOutcomes(tenantId: string): Promise<Outcome[]> {
  const result = await forwardedGet<{ outcomes: Outcome[] }>(`/tenants/${tenantId}/outcomes`);
  return result?.outcomes ?? [];
}

export async function getOutcome(tenantId: string, outcomeId: string): Promise<Outcome | null> {
  const result = await forwardedGet<{ outcome: Outcome }>(
    `/tenants/${tenantId}/outcomes/${outcomeId}`,
  );
  return result?.outcome ?? null;
}
