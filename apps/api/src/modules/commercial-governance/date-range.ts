import { UnprocessableEntityException } from '@nestjs/common';

/** A window that ends before it starts is never in force, and approval would make it permanent. */
export function assertValidRange(from: Date, to: Date | null | undefined): void {
  if (to && to < from) {
    throw new UnprocessableEntityException('The end date cannot be before the start date.');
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
