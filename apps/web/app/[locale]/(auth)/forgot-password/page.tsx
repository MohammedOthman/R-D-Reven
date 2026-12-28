import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/src/i18n/navigation';
import { getCurrentUser } from '@/src/lib/auth/session';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';
import { ForgotPasswordForm } from './ForgotPasswordForm';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return workspaceMetadata(params, 'auth.forgotPassword.title');
}

export default async function ForgotPasswordPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const user = await getCurrentUser();
  if (user) {
    redirect({ href: '/workspace', locale });
  }

  return <ForgotPasswordForm />;
}
