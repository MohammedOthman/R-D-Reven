'use client';

import { startTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button, ErrorState } from '@revn/ui';
import { useRouter } from '@/src/i18n/navigation';

/**
 * `reset` alone only re-renders what the browser already has, which is the
 * failure. The page's data comes from the server, so ask for it again too.
 */
export function WorkspaceErrorScreen({ reset }: { reset: () => void }) {
  const t = useTranslations('common');
  const router = useRouter();
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <ErrorState
      title={t('workspaceErrorTitle')}
      description={t('workspaceErrorDescription')}
      action={
        <Button type="button" onClick={retry}>
          {t('retryWorkspace')}
        </Button>
      }
    />
  );
}
