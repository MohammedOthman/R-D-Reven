import { describe, it, expect } from 'vitest';
import { pilotDestination } from '@/src/lib/auth/pilot-destination';
import { outcomeVerifiers } from '@/src/lib/outcomes/verifiers';
import type { Contribution } from '@/src/lib/contributions/types';
import type { Evidence } from '@/src/lib/evidence/types';
import type { Outcome } from '@/src/lib/outcomes/types';
import type { MembershipRole } from '@/src/lib/tenant/types';

describe('pilot task handoffs', () => {
  it('keeps decision approval on the same review when switching to Executive', () => {
    expect(pilotDestination('/reviews/review-1', 'EXECUTIVE')).toBe('/reviews/review-1');
  });
  it('keeps outcome verification on the same record when switching to Reviewer', () => {
    expect(pilotDestination('/evidence-outcomes/outcome-1', 'REVIEWER')).toBe(
      '/evidence-outcomes/outcome-1',
    );
  });
  it('returns to the overview when the new role cannot open the current area', () => {
    expect(pilotDestination('/initiatives/initiative-1', 'REVIEWER')).toBe('/workspace');
    expect(pilotDestination('/partnerships/import', 'EXECUTIVE')).toBe('/workspace');
  });
  it('does not preserve account, unknown or external paths', () => {
    for (const path of [
      '/administration',
      '/sign-in',
      '//example.com',
      'https://example.com',
      '/unknown',
    ]) {
      expect(pilotDestination(path, 'OWNER')).toBe('/workspace');
    }
  });
  it('keeps permitted read-only commercial rules visible to a Reviewer', () => {
    expect(pilotDestination('/agreements/rules/rule-1', 'REVIEWER')).toBe(
      '/agreements/rules/rule-1',
    );
  });
});

describe('independent outcome verifier options', () => {
  const roles: MembershipRole[] = ['OWNER', 'ADMIN', 'EXECUTIVE', 'MANAGER', 'REVIEWER', 'GUEST'];
  const members = roles.map((role) => ({
    id: role,
    name: role,
    email: `${role.toLowerCase()}@test.example`,
    role,
    status: 'ACTIVE' as const,
  }));
  const outcome = (fields: Partial<Outcome>) =>
    ({ createdById: 'nobody', contentEditorIds: [], submittedById: null, ...fields }) as Outcome;
  const offered = (fields: Partial<Outcome>, submitterId?: string) =>
    outcomeVerifiers(members, outcome(fields), submitterId).map((m) => m.role);

  it('offers only eligible members and excludes the creator regardless of role', () => {
    expect(offered({ createdById: 'OWNER' })).toEqual(['ADMIN', 'REVIEWER']);
    expect(offered({ createdById: 'REVIEWER' })).toEqual(['OWNER', 'ADMIN']);
  });
  it('excludes everyone who edited, submitted or supplied proof', () => {
    expect(offered({ contentEditorIds: ['ADMIN'] })).toEqual(['OWNER', 'REVIEWER']);
    expect(offered({ submittedById: 'ADMIN' })).toEqual(['OWNER', 'REVIEWER']);
    expect(offered({}, 'ADMIN')).toEqual(['OWNER', 'REVIEWER']);
    expect(offered({ evidence: [{ createdById: 'OWNER' }] as Evidence[] })).toEqual([
      'ADMIN',
      'REVIEWER',
    ]);
    expect(offered({ evidence: [{ updatedById: 'OWNER' }] as Evidence[] })).not.toContain('OWNER');
    expect(offered({ contributions: [{ actorId: 'OWNER' }] as Contribution[] })).not.toContain(
      'OWNER',
    );
    expect(
      offered({
        contributions: [
          { createdById: 'OWNER', evidence: [{ createdById: 'REVIEWER' }] },
        ] as Contribution[],
      }),
    ).toEqual(['ADMIN']);
  });
  it('does not offer someone who has left', () => {
    const left = members.map((m) => ({ ...m, status: 'REMOVED' as const }));
    expect(outcomeVerifiers(left, outcome({}))).toEqual([]);
  });
  it('leaves no selectable value when nobody independent can verify', () => {
    expect(
      outcomeVerifiers(
        members.filter((m) => ['OWNER', 'MANAGER'].includes(m.role)),
        outcome({ createdById: 'OWNER' }),
      ),
    ).toEqual([]);
  });
});
