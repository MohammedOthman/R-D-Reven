import { setRequestLocale, getTranslations } from 'next-intl/server';
import { ForbiddenState } from '@revn/ui';
import { getCurrentTenant } from '@/src/lib/tenant/session';
import { getArchivedAccounts, getEcosystemGraph } from '@/src/lib/ecosystem/session';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';
import { EcosystemContent } from './EcosystemContent';
import { EcosystemLoadError } from './EcosystemLoadError';

// PRD §2.3 "Portfolio read" shape — everyone inside the tenant except Guest.
const READ_ROLES = ['OWNER', 'ADMIN', 'EXECUTIVE', 'MANAGER', 'REVIEWER'];
const WRITE_ROLES = ['OWNER', 'ADMIN', 'MANAGER'];

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return workspaceMetadata(params, 'nav.ecosystem');
}

export default async function EcosystemPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const { tenant, role } = await getCurrentTenant();
  if (!tenant || !role || !READ_ROLES.includes(role)) {
    const t = await getTranslations('ecosystem.forbidden');
    return <ForbiddenState title={t('title')} description={t('description')} />;
  }

  const canWrite = WRITE_ROLES.includes(role);
  let data;
  try {
    data = await Promise.all([
      getEcosystemGraph(tenant.id, { failOnError: true }),
      canWrite ? getArchivedAccounts(tenant.id) : [],
    ]);
  } catch {
    data = null;
  }
  if (!data?.[0]) return <EcosystemLoadError />;
  const [graph, archived] = data;

  return (
    <EcosystemContent
      tenantId={tenant.id}
      graph={graph}
      archived={archived}
      pilotMode={process.env.PILOT_AUTO_LOGIN === 'true'}
      currentRole={role}
    />
  );
}
