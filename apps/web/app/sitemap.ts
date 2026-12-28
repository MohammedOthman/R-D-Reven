import type { MetadataRoute } from 'next';
import { notFound } from 'next/navigation';
import { locales } from '@/src/i18n/config';
import { homeAddresses, publicOrigin } from '@/src/lib/public-origin';

export const dynamic = 'force-dynamic';

/** The homepage in each language is all there is to index. Sitemaps need full addresses. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = publicOrigin();
  if (!origin) notFound();
  const languages = homeAddresses(origin);
  return locales.map((locale) => ({ url: languages[locale], alternates: { languages } }));
}
