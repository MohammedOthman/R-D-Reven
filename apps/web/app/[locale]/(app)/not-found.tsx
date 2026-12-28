import { getTranslations } from 'next-intl/server';
import { SearchX } from 'lucide-react';
import { EmptyState, buttonVariants } from '@revn/ui';
import { Link } from '@/src/i18n/navigation';

/** A record that is not there, or not this person's to see: the API answers both the same way. */
export default async function WorkspaceNotFound() {
  const t = await getTranslations('common');
  return (
    <EmptyState
      icon={<SearchX className="size-6" aria-hidden="true" />}
      title={t('recordNotFoundTitle')}
      description={t('recordNotFoundDescription')}
      action={
        <Link href="/workspace" className={buttonVariants({ variant: 'secondary' })}>
          {t('backToCommandCenter')}
        </Link>
      }
    />
  );
}
