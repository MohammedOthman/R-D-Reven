import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/src/i18n/navigation';
import { getCurrentUser } from '@/src/lib/auth/session';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';
import { SignedInNotice } from '@/src/components/SignedInNotice';
import { ResetPasswordForm } from './ResetPasswordForm';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return workspaceMetadata(params, 'auth.resetPassword.title');
}

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale } = await params;
  const { token } = await searchParams;
  setRequestLocale(locale);

  const user = await getCurrentUser();
  if (user && token) return <SignedInNotice email={user.email} kind="reset" />;
  if (user) {
    redirect({ href: '/workspace', locale });
  }

  return <ResetPasswordForm token={token} />;
}
