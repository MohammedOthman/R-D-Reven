'use client';

import { useMemo, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { DirectionProvider, ToastProvider, UiLabelsProvider, type UiLabels } from '@revn/ui';
import { localeDirection, type Locale } from '@/src/i18n/config';

/** Gives every shared component the reader's language and direction, so no page has to. */
export function LocalizedUi({ children }: { children: ReactNode }) {
  const locale = useLocale() as Locale;
  const t = useTranslations('common');
  const labels = useMemo<UiLabels>(
    () => ({
      clearSearch: t('clearSearch'),
      close: t('close'),
      dismissToast: t('dismissToast'),
      errorDescription: t('errorDescription'),
      errorTitle: t('errorTitle'),
      forbiddenDescription: t('forbiddenDescription'),
      forbiddenTitle: t('forbiddenTitle'),
      loading: t('loading'),
      loadingTable: t('loadingTable'),
      noRecords: t('noRecords'),
      notification: t('notification'),
      notifications: (hotkey) => t('notifications', { hotkey }),
      optional: t('optional'),
      primaryNavigation: t('navigation'),
      showMore: (remaining) => t('showMore', { remaining }),
      toggleNavigation: t('toggleNavigation'),
      toggleSidebar: t('toggleNavigation'),
    }),
    [t],
  );

  return (
    <UiLabelsProvider labels={labels}>
      <DirectionProvider dir={localeDirection[locale]}>
        <ToastProvider>{children}</ToastProvider>
      </DirectionProvider>
    </UiLabelsProvider>
  );
}
