'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, type ButtonProps } from '@revn/ui';
import { useRouter } from '@/src/i18n/navigation';
import { signOut } from '@/src/lib/auth/client';
import { FormError } from './FormError';

/** The way out of pages that have no workspace shell around them. */
export function SignOutButton({ variant = 'ghost' }: { variant?: ButtonProps['variant'] }) {
  const t = useTranslations();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const leave = async () => {
    setLeaving(true);
    setFailed(false);
    try {
      await signOut();
      router.replace('/sign-in');
      router.refresh();
    } catch {
      setFailed(true);
      setLeaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <FormError message={failed ? t('auth.signedIn.signOutError') : null} />
      <Button type="button" variant={variant} loading={leaving} onClick={leave} className="w-full">
        {t('common.signOut')}
      </Button>
    </div>
  );
}
