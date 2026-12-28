'use client';

import { useCallback, useTransition } from 'react';
import { useRouter } from '@/src/i18n/navigation';

/**
 * Refetches the page's server data and says when it has arrived. Keep a
 * button that changes a record busy until then: it still holds the old
 * version, and a second click would blame "someone else" for the conflict.
 */
export function useRefresh(): [refreshing: boolean, refresh: () => void] {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);
  return [refreshing, refresh];
}
