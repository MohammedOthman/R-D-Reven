import type { MetadataRoute } from 'next';
import { publicOrigin } from '@/src/lib/public-origin';

export const dynamic = 'force-dynamic';

/**
 * Pages other than the homepage stay out of search through their own noindex
 * tag. They are not disallowed here: a crawler that may not open a page never
 * sees its tag, and can still list the bare address.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = publicOrigin();
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
  };
}
