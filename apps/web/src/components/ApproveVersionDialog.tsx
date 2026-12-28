'use client';

import { useTranslations } from 'next-intl';
import { useWorkspaceDay } from './WorkspaceFormat';
import { ConfirmDialog } from './ConfirmDialog';
import { versionToClose, type ApprovableVersion } from '@/src/lib/agreements/version-approval';

/** Asks before approving an agreement or commercial rule version, which freezes it. */
export function ApproveVersionDialog({
  version,
  versions,
  onConfirm,
  onClose,
}: {
  version: ApprovableVersion;
  /** Every version of the same agreement or rule. */
  versions: ApprovableVersion[];
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useTranslations('agreements.approveConfirm');
  const formatDay = useWorkspaceDay();
  const closing = versionToClose(version, versions);
  return (
    <ConfirmDialog
      title={t('title', { number: version.versionNumber })}
      description={t('description')}
      confirmLabel={t('confirm')}
      destructive={false}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      {closing && (
        <p className="text-ink text-sm">
          {t('closesEarlier', {
            number: closing.versionNumber,
            date: formatDay(closing.lastDay),
          })}{' '}
          {version.effectiveTo && t('leavesGap', { date: formatDay(version.effectiveTo) })}
        </p>
      )}
    </ConfirmDialog>
  );
}
