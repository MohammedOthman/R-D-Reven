import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { buttonVariants } from '@revn/ui';
import { locales, localeDirection } from '@/src/i18n/config';
import './globals.css';

export const metadata: Metadata = {
  title: 'Page not found · الصفحة غير موجودة · Reven',
  icons: { icon: '/brand/reven-mark.svg' },
  robots: { index: false, follow: false },
};

/**
 * For addresses that carry no language, such as /old-page.html. Everything
 * else gets a language from proxy.ts and lands on `[locale]/not-found.tsx`.
 * Next sends this file along with every page, so it reads nothing from the
 * request and simply says it in both languages.
 */
export default async function RootNotFound() {
  const translations = await Promise.all(
    locales.map((locale) => getTranslations({ locale, namespace: 'common' })),
  );
  return (
    <html lang="en" dir="ltr">
      <body>
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-12 p-6">
          {locales.map((locale, index) => {
            const t = translations[index]!;
            return (
              <section
                key={locale}
                lang={locale}
                dir={localeDirection[locale]}
                className="flex flex-col items-start gap-4 text-start"
              >
                <h1 className="text-ink text-2xl font-bold">{t('notFoundTitle')}</h1>
                <p className="text-muted-body text-sm leading-relaxed">
                  {t('notFoundDescription')}
                </p>
                {/* A full page load: this document has no fonts or providers to keep. */}
                <a href={`/${locale}`} className={buttonVariants({ variant: 'secondary' })}>
                  {t('notFoundHome')}
                </a>
              </section>
            );
          })}
        </main>
      </body>
    </html>
  );
}
