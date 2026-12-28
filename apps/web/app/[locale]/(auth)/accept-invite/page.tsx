import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/src/i18n/navigation';
import { getCurrentUser } from '@/src/lib/auth/session';
import { SignedInNotice } from '@/src/components/SignedInNotice';
import { AcceptInviteForm } from './AcceptInviteForm';
import { SERVER_API_URL } from '@/src/lib/api/server-url';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';

interface InvitationPreview {
  email: string;
  tenantName: string;
  role: string;
}

async function fetchPreview(token: string): Promise<InvitationPreview | null> {
  const res = await fetch(`${SERVER_API_URL}/auth/invitations/${encodeURIComponent(token)}`, {
    cache: 'no-store',
  });
  // Only the API can say the link is bad. If it is down, the error page offers
  // another try instead of telling someone to ask for a new invitation.
  if (res.status >= 500) throw new Error(`The API answered ${res.status}.`);
  if (!res.ok) return null;
  return (await res.json()) as InvitationPreview;
}

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return workspaceMetadata(params, 'auth.acceptInvite.title');
}

export default async function AcceptInvitePage({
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
  if (user && !token) {
    redirect({ href: '/workspace', locale });
  }

  // Checked first: nobody should sign out for a link that no longer works.
  const preview = token ? await fetchPreview(token) : null;
  if (user && preview) return <SignedInNotice email={user.email} kind="invite" />;

  return <AcceptInviteForm token={token} preview={preview} />;
}
