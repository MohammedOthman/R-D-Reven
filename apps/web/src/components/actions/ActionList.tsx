'use client';

import { useTranslations } from 'next-intl';
import { EmptyState, StatusBadge } from '@revn/ui';
import { DialogOpener } from '@/src/components/DialogOpener';
import { Parts } from '@/src/components/Parts';
import { useWorkspaceDay } from '@/src/components/WorkspaceFormat';
import { isActionOpen, type Action, type ActionStatus } from '@/src/lib/actions/types';

const ACTION_TONE: Record<ActionStatus, 'neutral' | 'accent' | 'positive' | 'caution' | 'alert'> = {
  OPEN: 'neutral',
  IN_PROGRESS: 'accent',
  BLOCKED: 'caution',
  DONE: 'positive',
  CANCELLED: 'alert',
};

/** The actions of an initiative or a review. */
export function ActionList({
  actions,
  emptyTitle,
  memberName,
  canWrite,
  parentClosed,
  busy,
  onUpdate,
}: {
  actions: Action[];
  emptyTitle: string;
  memberName: (userId: string | null) => string;
  canWrite: boolean;
  /** Actions left open on a finished record can still be worked. The rest are history. */
  parentClosed: boolean;
  busy: boolean;
  onUpdate: (action: Action) => void;
}) {
  const formatDay = useWorkspaceDay();
  const t = useTranslations('initiatives');

  if (actions.length === 0) return <EmptyState title={emptyTitle} />;
  return actions.map((a) => (
    <div
      key={a.id}
      className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-[var(--border-default)] px-3 py-2"
    >
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1 break-words">
        <p className="text-ink text-sm font-medium">{a.title}</p>
        <p className="text-muted-body text-xs">
          <Parts
            items={[
              a.assigneeUserId ? memberName(a.assigneeUserId) : a.assigneeExternalName,
              a.dueDate && formatDay(a.dueDate),
            ]}
          />
        </p>
        {a.blockerReason && (
          <p className="text-muted-body text-xs whitespace-pre-wrap">
            {t('blockerReasonLabel')}: <bdi>{a.blockerReason}</bdi>
          </p>
        )}
        {a.completionNote && (
          <p className="text-muted-body text-xs whitespace-pre-wrap">
            {t('completionNoteLabel')}: <bdi>{a.completionNote}</bdi>
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <StatusBadge label={t(`actionStatus.${a.status}`)} tone={ACTION_TONE[a.status]} />
        {canWrite && (!parentClosed || isActionOpen(a.status)) && (
          <DialogOpener
            busy={busy}
            variant="ghost"
            size="sm"
            aria-label={`${t('updateButton')}: ${a.title}`}
            onClick={() => onUpdate(a)}
          >
            {t('updateButton')}
          </DialogOpener>
        )}
      </div>
    </div>
  ));
}
