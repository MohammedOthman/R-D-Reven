import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { Partnership } from './types';

/** Only called after the page has already confirmed read access via `getCurrentTenant()`'s role. */
export async function getPartnerships(
  tenantId: string,
  options: { failOnError?: boolean } = {},
): Promise<Partnership[]> {
  const result = await forwardedGet<{ partnerships: Partnership[] }>(
    `/tenants/${tenantId}/partnerships`,
  );
  if (!result && options.failOnError) throw new Error('Could not load the portfolio.');
  return result?.partnerships ?? [];
}
