import type { ReactNode } from 'react';
import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/src/i18n/navigation';
import { getCurrentUser } from '@/src/lib/auth/session';
import { getCurrentTenant } from '@/src/lib/tenant/session';
import { AccessPausedNotice } from '@/src/components/AccessPausedNotice';
import { SignOutButton } from '@/src/components/SignOutButton';
import { CenteredCardLayout } from '@/src/components/CenteredCardLayout';

export default async function OnboardingLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const user = await getCurrentUser();
  if (!user) {
    return redirect({ href: '/sign-in', locale });
  }

  const { tenant, pausedIn } = await getCurrentTenant();
  if (tenant) {
    return redirect({ href: '/workspace', locale });
  }

  return (
    <CenteredCardLayout>
      {pausedIn ? (
        <AccessPausedNotice organization={pausedIn} email={user.email} />
      ) : (
        <div className="flex flex-col gap-3">
          {children}
          <SignOutButton />
        </div>
      )}
    </CenteredCardLayout>
  );
}
