import { setRequestLocale } from 'next-intl/server';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';
import { CreateOrganizationForm } from './CreateOrganizationForm';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return workspaceMetadata(params, 'onboarding.createOrganization.title');
}

export default async function CreateOrganizationPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return <CreateOrganizationForm />;
}
