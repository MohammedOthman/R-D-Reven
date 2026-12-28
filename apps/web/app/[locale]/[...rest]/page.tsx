import { notFound } from 'next/navigation';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';

// Without this, Next would store a rendered 404 for every address anyone tries.
export const dynamic = 'force-dynamic';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return workspaceMetadata(params, 'common.notFoundTitle');
}

/** Next has no page for this address, so nothing would otherwise pick the localized 404. */
export default function UnknownPage() {
  notFound();
}
