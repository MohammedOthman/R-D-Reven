'use client';

import { useTranslations } from 'next-intl';
import { Network } from 'lucide-react';
import { Button, EmptyState } from '@revn/ui';
import { useRefresh } from '@/src/lib/use-refresh';

/** The map could not be loaded. Asks for it again without losing the page. */
export function EcosystemLoadError() {
  const t = useTranslations('ecosystem');
  const [refreshing, refresh] = useRefresh();
  return (
    <EmptyState
      icon={<Network className="size-6" aria-hidden="true" />}
      title={t('errorTitle')}
      description={t('errorDescription')}
      action={
        <Button onClick={refresh} loading={refreshing}>
          {t('retry')}
        </Button>
      }
    />
  );
}
