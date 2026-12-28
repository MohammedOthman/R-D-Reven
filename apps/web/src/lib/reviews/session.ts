import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { Review } from './types';

export async function getReviews(tenantId: string): Promise<Review[]> {
  const result = await forwardedGet<{ reviews: Review[] }>(`/tenants/${tenantId}/reviews`);
  return result?.reviews ?? [];
}

export async function getReview(tenantId: string, reviewId: string): Promise<Review | null> {
  const result = await forwardedGet<{ review: Review }>(`/tenants/${tenantId}/reviews/${reviewId}`);
  return result?.review ?? null;
}
