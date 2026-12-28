'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/src/i18n/navigation';
import { Fact, FactGrid } from '@/src/components/Fact';
import { useWorkspaceDate, useWorkspaceDay } from '@/src/components/WorkspaceFormat';
import type { ReviewSnapshotData } from '@/src/lib/reviews/types';

/** Where the partnership and its initiatives stood when preparation began. */
export function ReviewSnapshot({
  snapshot,
  capturedAt,
  linkInitiatives,
}: {
  snapshot: ReviewSnapshotData;
  capturedAt: string | null;
  linkInitiatives: boolean;
}) {
  const t = useTranslations('reviews');
  const tPartnership = useTranslations('visual');
  const tInitiative = useTranslations('initiatives');
  const formatDate = useWorkspaceDate();
  const formatDay = useWorkspaceDay();

  const { partnership } = snapshot;
  const initiatives = snapshot.initiatives ?? [];
  // A stage or health this version of the app has no words for reads as a gap.
  const label = (translate: typeof tInitiative, group: string, value?: string | null) =>
    value && translate.has(`${group}.${value}`) ? translate(`${group}.${value}`) : '—';

  return (
    <section
      className="flex flex-col gap-3 border-t border-[var(--border-default)] pt-4 text-sm"
      aria-labelledby="review-snapshot-heading"
    >
      <div>
        <h2 id="review-snapshot-heading" className="text-ink font-medium">
          {t('snapshotLabel')}
        </h2>
        {capturedAt && (
          <p className="text-muted-body text-xs">
            {t('snapshotCapturedAt', { date: formatDate(capturedAt, true) })}
          </p>
        )}
      </div>
      <FactGrid>
        <Fact label={t('snapshotStageLabel')}>
          {label(tPartnership, 'stage', partnership?.stage)}
        </Fact>
        <Fact label={t('snapshotHealthLabel')}>
          {label(tPartnership, 'health', partnership?.health ?? 'UNASSESSED')}
        </Fact>
        <Fact label={t('nextReviewLabel')}>
          {partnership?.nextReviewAt ? formatDay(partnership.nextReviewAt) : '—'}
        </Fact>
      </FactGrid>
      <div>
        <h3 className="text-muted-body text-xs tracking-[var(--tracking-label)] uppercase">
          {t('snapshotInitiativesLabel')}
        </h3>
        {initiatives.length === 0 ? (
          <p className="text-ink">{t('snapshotNoInitiatives')}</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-2">
            {initiatives.map((initiative, index) => (
              <li key={initiative.id ?? index} className="break-words">
                {initiative.id && linkInitiatives ? (
                  <Link
                    href={`/initiatives/${initiative.id}`}
                    prefetch={false}
                    className="text-accent-deep font-medium underline-offset-4 hover:underline"
                  >
                    <bdi>{initiative.objective || t('snapshotUntitledInitiative')}</bdi>
                  </Link>
                ) : (
                  <span className="text-ink font-medium">
                    <bdi>{initiative.objective || t('snapshotUntitledInitiative')}</bdi>
                  </span>
                )}
                <span className="text-muted-body">
                  {' '}
                  · {label(tInitiative, 'stage', initiative.stage)}
                  {initiative.health && ` · ${label(tInitiative, 'health', initiative.health)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
