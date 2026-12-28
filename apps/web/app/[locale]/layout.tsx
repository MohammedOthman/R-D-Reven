import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/src/i18n/routing';
import { localeDirection, type Locale } from '@/src/i18n/config';
import { fontVariablesForLocale } from '@/src/lib/fonts';
import { LocalizedUi } from '@/src/components/LocalizedUi';
import '../globals.css';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale: hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
  });
  return {
    title: `${t('nav.sectionCore')} · Reven`,
    applicationName: 'Reven',
    icons: { icon: '/brand/reven-mark.svg' },
    // Only the public homepage turns this off.
    robots: { index: false, follow: false },
    description: t('brand.tagline'),
  };
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const direction = localeDirection[locale as Locale];

  return (
    <html lang={locale} dir={direction} className={fontVariablesForLocale(locale)}>
      <body>
        <NextIntlClientProvider>
          <LocalizedUi>{children}</LocalizedUi>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
