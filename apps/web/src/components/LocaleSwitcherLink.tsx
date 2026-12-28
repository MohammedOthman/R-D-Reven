'use client';

import { Suspense } from 'react';
import { Globe } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, usePathname } from '@/src/i18n/navigation';
import { locales, localeLabel, type Locale } from '@/src/i18n/config';
import { cn } from '@revn/ui';

function SwitcherLink({ className, query = '' }: { className?: string; query?: string }) {
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const t = useTranslations('common');
  const otherLocale = locales.find((candidate) => candidate !== locale)!;

  return (
    <Link
      href={query ? `${pathname}?${query}` : pathname}
      locale={otherLocale}
      aria-label={`${t('language')}: ${localeLabel[otherLocale]}`}
      className={cn('inline-flex items-center gap-1.5 text-sm', className)}
    >
      <Globe className="size-4" aria-hidden="true" />
      <span lang={otherLocale}>{localeLabel[otherLocale]}</span>
    </Link>
  );
}

function SwitcherLinkWithQuery({ className }: { className?: string }) {
  return <SwitcherLink className={className} query={useSearchParams().toString()} />;
}

/**
 * Keeps the query string: invitation and password-reset links carry their
 * token there, and dropping it tells the reader a good link is invalid.
 * Reading the query needs a Suspense boundary on prerendered pages.
 */
export function LocaleSwitcherLink({ className }: { className?: string }) {
  return (
    <Suspense fallback={<SwitcherLink className={className} />}>
      <SwitcherLinkWithQuery className={className} />
    </Suspense>
  );
}
