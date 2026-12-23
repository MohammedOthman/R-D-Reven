import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { Partner } from './types';

/** Only called after the page has already confirmed read access via `getCurrentTenant()`'s role. */
export async function getPartners(
  tenantId: string,
  options: { failOnError?: boolean } = {},
): Promise<Partner[]> {
  const result = await forwardedGet<{ partners: Partner[] }>(`/tenants/${tenantId}/partners`);
  if (!result && options.failOnError) throw new Error('Could not load the portfolio.');
  return result?.partners ?? [];
}
