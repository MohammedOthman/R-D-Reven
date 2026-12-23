'use client';

import { useTranslations } from 'next-intl';
import { Button, ErrorState } from '@revn/ui';

/** Catches what `(app)/error.tsx` cannot: a failure in that group's own layout, such as the API being down. */
export default function LocaleError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('common');
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <ErrorState
        title={t('workspaceErrorTitle')}
        description={t('workspaceErrorDescription')}
        action={
          <Button type="button" onClick={reset}>
            {t('retryWorkspace')}
          </Button>
        }
      />
    </main>
  );
}
