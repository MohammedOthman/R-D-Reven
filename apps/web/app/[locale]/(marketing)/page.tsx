import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { homeAddresses, isPilot, publicOrigin } from '@/src/lib/public-origin';
import { RevenHome } from '@/src/components/home/RevenHome';
import { locales, type Locale } from '@/src/i18n/config';
import '@/src/components/home/home.css';

// One image serves both authenticated and pilot apps; read the runtime flag
// on each request rather than baking the build environment into public CTAs.
export const dynamic = 'force-dynamic';

const openGraphLocale: Record<Locale, string> = { en: 'en_US', ar: 'ar_SA' };

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  // /old-page.html lands here as an unknown language; the layout answers 404.
  if (!hasLocale(locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'home' });
  const title = t('pageTitle');
  const description = `${t('positioning')} ${t('heroDescription')}`;
  if (isPilot()) return { title, description };

  const origin = publicOrigin();
  const indexed = { title, description, robots: { index: true, follow: true } };
  if (!origin) return indexed;

  const languages = homeAddresses(origin);
  const url = languages[locale];
  const image = {
    url: `${origin}/brand/home/social-${locale}.jpg`,
    width: 1200,
    height: 630,
    alt: description,
  };
  return {
    ...indexed,
    alternates: { canonical: url, languages },
    openGraph: {
      type: 'website',
      siteName: 'Reven',
      locale: openGraphLocale[locale],
      alternateLocale: locales.filter((other) => other !== locale).map((o) => openGraphLocale[o]),
      url,
      title,
      description,
      images: [image],
    },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <RevenHome pilotMode={isPilot()} />;
}
