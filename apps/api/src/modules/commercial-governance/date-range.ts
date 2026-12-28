import { UnprocessableEntityException } from '@nestjs/common';
import { withReason } from '../../common/reason';

/** A window that ends before it starts is never in force, and approval would make it permanent. */
export function assertValidRange(from: Date, to: Date | null | undefined): void {
  if (to && to < from) {
    throw new UnprocessableEntityException(
      withReason('commercial.endBeforeStart', 'The end date cannot be before the start date.'),
    );
  }
}

// Shared by Agreement and Commercial Rule version approval — both apply the
// identical "no two approved versions may cover overlapping effective
// windows" rule (AGR-02/RULE-03's shared acceptance gate; T-011).
export function rangesOverlap(
  aFrom: Date,
  aTo: Date | null,
  bFrom: Date,
  bTo: Date | null,
): boolean {
  const aEnd = aTo ?? new Date(8640000000000000);
  const bEnd = bTo ?? new Date(8640000000000000);
  return aFrom <= bEnd && bFrom <= aEnd;
}

interface ApprovedVersion {
  id: string;
  versionNumber: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Makes room for a version about to be approved. An open-ended version that
 * started earlier ends the day before this one begins: otherwise it could
 * never be followed by another, since an approved version can't be edited.
 * Any other overlap is refused, because no choice of dates is obvious there.
 *
 * Returns the versions to close and the last day each one is in force.
 */
export function closeOpenEnded<T extends ApprovedVersion>(
  from: Date,
  to: Date | null,
  approved: T[],
): { version: T; effectiveTo: Date }[] {
  const dayBefore = new Date(from.getTime() - DAY_MS);
  const closing: { version: T; effectiveTo: Date }[] = [];
  for (const version of approved) {
    if (!rangesOverlap(from, to, version.effectiveFrom, version.effectiveTo)) continue;
    if (version.effectiveTo !== null || version.effectiveFrom > dayBefore) {
      throw new UnprocessableEntityException(
        withReason(
          'commercial.datesOverlap',
          `These dates overlap with version ${version.versionNumber}, which is already approved.`,
          { version: version.versionNumber },
        ),
      );
    }
    closing.push({ version, effectiveTo: dayBefore });
  }
  return closing;
}
