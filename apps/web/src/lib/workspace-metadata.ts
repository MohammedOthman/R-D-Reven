import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

/** "Page · Reven" in the reader's language, so open tabs can be told apart. */
export async function workspaceMetadata(
  params: Promise<{ locale: string }>,
  titleKey: string,
): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: `${t(titleKey)} · Reven` };
}
