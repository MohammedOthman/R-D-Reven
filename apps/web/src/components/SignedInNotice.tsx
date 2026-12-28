'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { UserRoundCheck } from 'lucide-react';
import { Button, Card, CardContent, buttonVariants } from '@revn/ui';
import { Link, useRouter } from '@/src/i18n/navigation';
import { signOut } from '@/src/lib/auth/client';
import { FormError } from './FormError';

/**
 * Shown when someone already signed in opens a reset or invitation link. The
 * link may be meant for another account, so they choose. Signing out renders
 * the same address again, now with its form.
 */
export function SignedInNotice({ email, kind }: { email: string; kind: 'reset' | 'invite' }) {
  const t = useTranslations('auth.signedIn');
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const handleSignOut = async () => {
    setLeaving(true);
    setFailed(false);
    try {
      await signOut();
      router.refresh();
    } catch {
      setFailed(true);
      setLeaving(false);
    }
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 text-start">
        <UserRoundCheck className="text-accent size-7" aria-hidden="true" />
        <h1 className="font-display text-ink text-xl font-extrabold">{t('title')}</h1>
        <p className="font-body text-muted-body text-sm leading-relaxed">
          {t.rich(kind, {
            email,
            account: (chunks) => (
              <bdi className="text-ink font-semibold wrap-anywhere">{chunks}</bdi>
            ),
          })}
        </p>
        <FormError message={failed ? t('signOutError') : null} />
        <Button type="button" loading={leaving} onClick={handleSignOut} className="w-full">
          {t('signOut')}
        </Button>
        <Link
          href="/workspace"
          prefetch={false}
          className={buttonVariants({ variant: 'secondary', className: 'w-full' })}
        >
          {t('stay')}
        </Link>
      </CardContent>
    </Card>
  );
}
