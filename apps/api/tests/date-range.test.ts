import { describe, expect, it } from 'vitest';
import { closeOpenEnded, rangesOverlap } from '../src/modules/commercial-governance/date-range';

describe('rangesOverlap', () => {
  it('detects two closed ranges that overlap', () => {
    expect(
      rangesOverlap(
        new Date('2026-01-01'),
        new Date('2026-06-30'),
        new Date('2026-06-01'),
        new Date('2026-12-31'),
      ),
    ).toBe(true);
  });

  it('is false for two closed ranges that do not touch', () => {
    expect(
      rangesOverlap(
        new Date('2026-01-01'),
        new Date('2026-03-31'),
        new Date('2026-04-01'),
        new Date('2026-06-30'),
      ),
    ).toBe(false);
  });

  it('treats a null effectiveTo as open-ended, overlapping anything after its start', () => {
    expect(
      rangesOverlap(new Date('2026-01-01'), null, new Date('2030-01-01'), new Date('2031-01-01')),
    ).toBe(true);
  });

  it('is false when an open-ended range starts after the other range ends', () => {
    expect(
      rangesOverlap(new Date('2030-01-01'), null, new Date('2026-01-01'), new Date('2026-12-31')),
    ).toBe(false);
  });

  it('treats touching boundaries (one ends the day the other starts) as overlapping', () => {
    expect(
      rangesOverlap(new Date('2026-01-01'), new Date('2026-06-01'), new Date('2026-06-01'), null),
    ).toBe(true);
  });
});

describe('closeOpenEnded', () => {
  const approved = (from: string, to: string | null) => ({
    id: from,
    versionNumber: 1,
    effectiveFrom: new Date(from),
    effectiveTo: to ? new Date(to) : null,
  });
  const close = (from: string, to: string | null, versions: ReturnType<typeof approved>[]) =>
    closeOpenEnded(new Date(from), to ? new Date(to) : null, versions);

  it('ends an earlier open-ended version the day before the new one starts', () => {
    const open = approved('2027-01-01', null);
    expect(close('2028-03-01', null, [open])).toEqual([
      { version: open, effectiveTo: new Date('2028-02-29') },
    ]);
  });

  it('leaves versions alone that do not overlap', () => {
    expect(close('2028-01-01', null, [approved('2027-01-01', '2027-12-31')])).toEqual([]);
  });

  it.each([
    ['starts the same day', '2027-01-01', approved('2027-01-01', null)],
    ['starts before the open-ended one', '2026-01-01', approved('2027-01-01', null)],
    ['overlaps a version with an end date', '2027-06-01', approved('2027-01-01', '2027-12-31')],
  ])('refuses a version that %s', (_case, from, version) => {
    expect(() => close(from, null, [version])).toThrow(/overlap with version 1/);
  });

  it('refuses rather than leave an earlier version ending before it starts', () => {
    expect(() =>
      close('2027-01-01T12:00:00Z', null, [approved('2027-01-01T00:00:00Z', null)]),
    ).toThrow(/overlap/);
  });
});
