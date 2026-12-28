import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { ArchivedAccount, EcosystemAccountDetail, EcosystemGraph } from './types';

export async function getEcosystemGraph(
  tenantId: string,
  options: { failOnError?: boolean } = {},
): Promise<EcosystemGraph | null> {
  const result = await forwardedGet<{ graph: EcosystemGraph }>(
    `/tenants/${tenantId}/ecosystem/graph`,
  );
  if (!result && options.failOnError) throw new Error('Could not load the ecosystem graph.');
  return result?.graph ?? null;
}

export function getEcosystemAccount(
  tenantId: string,
  accountId: string,
): Promise<EcosystemAccountDetail | null> {
  return forwardedGet<EcosystemAccountDetail>(
    `/tenants/${tenantId}/ecosystem/accounts/${accountId}`,
  );
}

export async function getArchivedAccounts(tenantId: string): Promise<ArchivedAccount[]> {
  const result = await forwardedGet<{ accounts: ArchivedAccount[] }>(
    `/tenants/${tenantId}/ecosystem/archived-accounts`,
  );
  return result?.accounts ?? [];
}
