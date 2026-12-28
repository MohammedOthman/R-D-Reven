import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Metadata } from 'next';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { generateMetadata as homeMetadata } from '@/app/[locale]/(marketing)/page';

vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ locale }: { locale: string }) => {
    const home = (locale === 'ar' ? ar : en).home as unknown as Record<string, string>;
    return (key: string) => home[key];
  },
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
}));
vi.mock('@/src/components/home/RevenHome', () => ({ RevenHome: () => null }));

const home = (locale: string): Promise<Metadata> =>
  homeMetadata({ params: Promise.resolve({ locale }) });

beforeEach(() => {
  vi.stubEnv('WEB_ORIGIN', 'https://reven.example/');
  vi.stubEnv('PILOT_AUTO_LOGIN', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('what search engines are told', () => {
  it('indexes the homepage in both languages under the public address', async () => {
    const metadata = await home('ar');
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates).toEqual({
      canonical: 'https://reven.example/ar',
      languages: {
        en: 'https://reven.example/en',
        ar: 'https://reven.example/ar',
        'x-default': 'https://reven.example/',
      },
    });
    expect(metadata.openGraph).toMatchObject({
      url: 'https://reven.example/ar',
      locale: 'ar_SA',
      alternateLocale: ['en_US'],
      images: [{ url: 'https://reven.example/brand/home/social-ar.jpg' }],
    });
    expect(robots().sitemap).toBe('https://reven.example/sitemap.xml');
    expect(sitemap().map(({ url }) => url)).toEqual([
      'https://reven.example/en',
      'https://reven.example/ar',
    ]);
  });

  it('reads the address on every request, not once at build time', () => {
    vi.stubEnv('WEB_ORIGIN', 'https://moved.example');
    expect(robots().sitemap).toBe('https://moved.example/sitemap.xml');
  });

  it.each(['', 'not a url'])('invents no address when WEB_ORIGIN is "%s"', async (origin) => {
    vi.stubEnv('WEB_ORIGIN', origin);
    const metadata = await home('en');
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates).toBeUndefined();
    expect(metadata.openGraph).toBeUndefined();
    expect(robots().sitemap).toBeUndefined();
    expect(() => sitemap()).toThrow('404');
  });

  it('keeps the pilot out, so the layout’s noindex stands', async () => {
    vi.stubEnv('PILOT_AUTO_LOGIN', 'true');
    const metadata = await home('en');
    expect(metadata.robots).toBeUndefined();
    expect(metadata.alternates).toBeUndefined();
    expect(robots().sitemap).toBeUndefined();
    expect(() => sitemap()).toThrow('404');
  });
});
