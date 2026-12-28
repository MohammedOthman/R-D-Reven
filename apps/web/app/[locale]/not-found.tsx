import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { buttonVariants } from '@revn/ui';
import { Link } from '@/src/i18n/navigation';

/** Any address outside the workspace that leads nowhere. Works signed in or out. */
export default async function NotFound() {
  const t = await getTranslations('common');
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-start justify-center gap-4 p-6 text-start">
      <Image src="/brand/reven-mark.svg" alt="Reven" width={132} height={38} className="mb-6" />
      <h1 className="font-display text-ink text-2xl font-bold sm:text-3xl">{t('notFoundTitle')}</h1>
      <p className="text-muted-body text-sm leading-relaxed">{t('notFoundDescription')}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        <Link href="/workspace" prefetch={false} className={buttonVariants()}>
          {t('notFoundWorkspace')}
        </Link>
        <Link href="/" className={buttonVariants({ variant: 'secondary' })}>
          {t('notFoundHome')}
        </Link>
      </div>
    </main>
  );
}
