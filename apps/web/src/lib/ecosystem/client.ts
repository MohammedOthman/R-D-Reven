'use client';

import { apiFetch } from '../api/client';
import type { EcosystemAccountDetail } from './types';

export function seedEcosystemExample(tenantId: string) {
  return apiFetch<{ result: { accounts: number; edges: number } }>(
    `/tenants/${tenantId}/ecosystem/seed-example`,
    { method: 'POST' },
  );
}

export interface CreateAccountInput {
  name: string;
  domain?: string;
  headcount?: number;
  hqCity?: string;
  hqCountry?: string;
  parentName?: string;
  technologies?: string[];
  keywords?: string[];
  industryCodes?: string[];
  lists?: string[];
}

export function createAccount(tenantId: string, input: CreateAccountInput) {
  return apiFetch<{ account: { id: string; name: string } }>(`/tenants/${tenantId}/accounts`, {
    method: 'POST',
    body: input,
  });
}

/** A field left out stays as it is. Null clears it. */
export type UpdateAccountInput = {
  version: number;
  name?: string;
  status?: 'ACTIVE' | 'ARCHIVED';
} & {
  [Field in Exclude<keyof CreateAccountInput, 'name'>]?: CreateAccountInput[Field] | null;
};

export function updateAccount(tenantId: string, accountId: string, input: UpdateAccountInput) {
  return apiFetch<{ account: { id: string; name: string; version: number } }>(
    `/tenants/${tenantId}/ecosystem/accounts/${accountId}`,
    { method: 'PATCH', body: input },
  );
}

export function getAccount(tenantId: string, accountId: string) {
  return apiFetch<EcosystemAccountDetail>(`/tenants/${tenantId}/ecosystem/accounts/${accountId}`);
}

export function rebuildEcosystemGraph(tenantId: string) {
  return apiFetch<{ result: { accounts: number; edges: number } }>(
    `/tenants/${tenantId}/ecosystem/rebuild`,
    { method: 'POST' },
  );
}
