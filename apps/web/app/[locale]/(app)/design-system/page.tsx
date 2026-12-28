import { setRequestLocale } from 'next-intl/server';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';
import { ForbiddenState } from '@revn/ui';
import { getCurrentTenant } from '@/src/lib/tenant/session';
import { DesignSystemShowcase } from './Showcase';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return workspaceMetadata(params, 'nav.designSystem');
}

export default async function DesignSystemPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  // A reference for whoever maintains the workspace, not a page for its members.
  const { role } = await getCurrentTenant();
  const allowed = role === 'OWNER' || role === 'ADMIN' || process.env.NODE_ENV === 'development';
  if (!allowed) {
    return <ForbiddenState />;
  }

  return <DesignSystemShowcase />;
}
