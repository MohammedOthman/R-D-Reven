'use client';

import { useFormatter, useTranslations } from 'next-intl';

/** Props that make a `DataTable` show 50 rows at a time, with its button in the reader's language. */
export function useTablePaging() {
  const t = useTranslations('common');
  const format = useFormatter();
  return {
    pageSize: 50,
    showMoreLabel: (remaining: number) => t('showMore', { remaining: format.number(remaining) }),
  };
}
