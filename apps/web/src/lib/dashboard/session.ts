import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { DashboardResponse } from './types';

export function getDashboard(tenantId: string): Promise<DashboardResponse | null> {
  return forwardedGet<DashboardResponse>(`/tenants/${tenantId}/dashboard`);
}
