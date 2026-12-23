'use client';

import { apiFetch } from '../api/client';
import type { Partnership, PartnershipHealth, PartnershipStage } from './types';

export function createPartnership(
  tenantId: string,
  partnerId: string,
  input: {
    ownerId?: string | null;
    sponsorId?: string | null;
    motion?: string | null;
    objective?: string | null;
    cadence?: string | null;
    nextReviewAt?: string | null;
  },
) {
  return apiFetch<{ partnership: Partnership }>(
    `/tenants/${tenantId}/partners/${partnerId}/partnership`,
    { method: 'POST', body: input },
  );
}

export function updatePartnership(
  tenantId: string,
  partnerId: string,
  input: {
    version: number;
    stage?: PartnershipStage;
    transitionReason?: string;
    ownerId?: string | null;
    sponsorId?: string | null;
    motion?: string | null;
    objective?: string | null;
    cadence?: string | null;
    health?: PartnershipHealth | null;
    nextReviewAt?: string | null;
  },
) {
  return apiFetch<{ partnership: Partnership }>(
    `/tenants/${tenantId}/partners/${partnerId}/partnership`,
    { method: 'PATCH', body: input },
  );
}
