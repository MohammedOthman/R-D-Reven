'use client';

import { useTranslations } from 'next-intl';
import { PauseCircle } from 'lucide-react';
import { Card, CardContent } from '@revn/ui';
import { SignOutButton } from './SignOutButton';

/** For someone whose organization has suspended them: there is nothing to set up, only someone to ask. */
export function AccessPausedNotice({
  organization,
  email,
}: {
  organization: string;
  email: string;
}) {
  const t = useTranslations('onboarding.accessPaused');
  const strong = (chunks: React.ReactNode) => (
    <bdi className="text-ink font-semibold wrap-anywhere">{chunks}</bdi>
  );
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 text-start">
        <PauseCircle className="text-accent size-7" aria-hidden="true" />
        <h1 className="font-display text-ink text-xl font-extrabold">{t('title')}</h1>
        <p className="font-body text-muted-body text-sm leading-relaxed">
          {t.rich('description', { organization, email, strong })}
        </p>
        <SignOutButton variant="primary" />
      </CardContent>
    </Card>
  );
}
