'use client';

import { useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ApiError } from './error';
import { describeApiError } from './translate-error';

/**
 * Turns whatever a request threw into one sentence in the reader's language.
 * The fallback covers network failures and anything the API did not explain.
 */
export function useApiErrorMessage() {
  const locale = useLocale();
  const t = useTranslations('apiTerms');
  return useCallback(
    (error: unknown, fallback: string): string => {
      if (!(error instanceof ApiError)) return fallback;
      const term = (value: string) => (t.has(value) ? t(value) : value);
      return describeApiError(error.body, locale, term) ?? fallback;
    },
    [locale, t],
  );
}
