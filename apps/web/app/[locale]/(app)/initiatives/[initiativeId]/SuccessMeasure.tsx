'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useWorkspaceDay } from '@/src/components/WorkspaceFormat';
import { formatAmount } from '@/src/lib/format/amount';

/**
 * Reads one field of the success measure, which the API stores as free-form
 * JSON: older initiatives can lack a field or hold a number instead of text.
 */
export function measureField(measure: Record<string, unknown> | null, key: string): string {
  const value = measure?.[key];
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

/** Shows only the fields that were filled in, and nothing when none were. */
export function SuccessMeasure({ measure }: { measure: Record<string, unknown> | null }) {
  const t = useTranslations('initiatives');
  const locale = useLocale();
  const formatDay = useWorkspaceDay();

  const target = measureField(measure, 'target');
  const date = measureField(measure, 'date');
  const fields = [
    [t('successMeasureTypeLabel'), measureField(measure, 'type')],
    [t('successMeasureTargetLabel'), target && formatAmount(target, locale)],
    [t('successMeasureUnitLabel'), measureField(measure, 'unit')],
    [t('successMeasureDateLabel'), date && formatDay(date)],
  ].filter(([, value]) => value);
  if (fields.length === 0) return null;

  return (
    <section className="text-sm" aria-labelledby="success-measure-heading">
      <h2
        id="success-measure-heading"
        className="text-muted-body text-xs tracking-[var(--tracking-label)] uppercase"
      >
        {t('successMeasureLabel')}
      </h2>
      <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
        {fields.map(([label, value]) => (
          <div key={label} className="flex gap-1.5">
            <dt className="text-muted-body">{label}:</dt>
            <dd className="text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
