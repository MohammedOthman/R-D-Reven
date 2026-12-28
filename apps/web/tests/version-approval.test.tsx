import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import en from '../messages/en.json';
import { WorkspaceFormatProvider } from '@/src/components/WorkspaceFormat';
import { AgreementWorkspace } from '@/app/[locale]/(app)/agreements/[agreementId]/AgreementWorkspace';
import { CommercialRuleWorkspace } from '@/app/[locale]/(app)/agreements/rules/[ruleId]/CommercialRuleWorkspace';
import { ApiError } from '@/src/lib/api/error';
import type { AgreementStatus, AgreementVersion } from '@/src/lib/agreements/types';
import type { CommercialRuleVersion } from '@/src/lib/commercial-rules/types';
import type { MemberSummary } from '@/src/lib/members/types';
import type { MembershipRole } from '@/src/lib/tenant/types';

const updateAgreement = vi.fn();
const updateAgreementVersion = vi.fn();
const updateCommercialRuleVersion = vi.fn();
const refresh = vi.fn();

vi.mock('@/src/lib/agreements/client', () => ({
  createAgreementVersion: vi.fn(),
  updateAgreement: (...args: unknown[]) => updateAgreement(...args),
  updateAgreementVersion: (...args: unknown[]) => updateAgreementVersion(...args),
}));
vi.mock('@/src/lib/commercial-rules/client', () => ({
  createCommercialRuleVersion: vi.fn(),
  testCommercialRuleVersion: vi.fn(),
  updateCommercialRuleVersion: (...args: unknown[]) => updateCommercialRuleVersion(...args),
}));
vi.mock('@/src/i18n/navigation', () => ({
  useRouter: () => ({ refresh: (...args: unknown[]) => refresh(...args), push: vi.fn() }),
}));

const person = (id: string, role: MembershipRole, status: MemberSummary['status'] = 'ACTIVE') => ({
  id,
  name: id,
  email: `${id}@example.test`,
  role,
  status,
});

const draft = {
  id: 'v2',
  versionNumber: 2,
  version: 3,
  effectiveFrom: '2027-06-01T00:00:00.000Z',
  effectiveTo: null,
  approvalStatus: 'DRAFT',
  contentEditorIds: ['writer'],
  terms: 'Terms',
  initiativeId: 'i1',
  initiative: { id: 'i1', objective: 'Launch in Jeddah' },
} as unknown as AgreementVersion;
const openEnded = {
  ...draft,
  id: 'v1',
  versionNumber: 1,
  effectiveFrom: '2027-01-01T00:00:00.000Z',
  approvalStatus: 'APPROVED',
  initiativeId: null,
  initiative: null,
} as AgreementVersion;

// Los Angeles is west of UTC, where a stored day used to show as the day before.
const show = (ui: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={en}>
      <WorkspaceFormatProvider timezone="America/Los_Angeles">{ui}</WorkspaceFormatProvider>
    </NextIntlClientProvider>,
  );

const showAgreement = ({
  versions = [draft],
  members = [person('writer', 'ADMIN'), person('other', 'REVIEWER')],
  role = 'OWNER',
  userId = 'reader',
  status = 'EFFECTIVE',
}: {
  versions?: AgreementVersion[];
  members?: MemberSummary[];
  role?: MembershipRole;
  userId?: string;
  status?: AgreementStatus;
} = {}) =>
  show(
    <AgreementWorkspace
      tenantId="t"
      initialAgreement={{
        id: 'a',
        partnershipId: 'p',
        sourceRef: 'MSA',
        status,
        version: 7,
        createdAt: '2027-01-01T00:00:00Z',
        versions,
      }}
      partnerName="Alpha"
      initiatives={[]}
      members={members}
      currentRole={role}
      currentUserId={userId}
    />,
  );

const approveButton = () => screen.queryByRole('button', { name: 'Approve' });

beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('approving a version', () => {
  it('is not offered to someone who edited it, and says why', () => {
    showAgreement({ userId: 'writer', role: 'ADMIN' });
    expect(approveButton()).toBeNull();
    expect(screen.getByText(/You edited this version/)).toBeInTheDocument();
  });

  it.each([
    ['CAPTURED', /once the agreement is in review/, true],
    ['SUSPENDED', /once it is effective again/, true],
    ['TERMINATED', null, false],
    ['EXPIRED', null, false],
  ] as const)('is not offered while the agreement is %s', (status, notice, editable) => {
    showAgreement({ status });
    expect(approveButton()).toBeNull();
    if (notice) expect(screen.getByText(notice)).toBeInTheDocument();
    expect(!!screen.queryByRole('button', { name: 'Edit' })).toBe(editable);
  });

  it('is offered to them when nobody else active could approve', () => {
    showAgreement({
      userId: 'writer',
      role: 'ADMIN',
      members: [
        person('writer', 'ADMIN'),
        person('left', 'OWNER', 'REMOVED'),
        person('away', 'REVIEWER', 'SUSPENDED'),
        person('manager', 'MANAGER'),
        person('exec', 'EXECUTIVE'),
      ],
    });
    expect(approveButton()).toBeEnabled();
    expect(screen.queryByText(/You edited this version/)).toBeNull();
  });

  it('says it is final, and which earlier version it ends', async () => {
    updateAgreementVersion.mockResolvedValue({});
    showAgreement({ versions: [openEnded, draft] });
    fireEvent.click(approveButton()!);
    const dialog = screen.getByRole('dialog', { name: 'Approve version 2?' });
    expect(dialog).toHaveTextContent('can no longer be edited');
    expect(dialog).toHaveTextContent('Version 1 has no end date. It will end on May 31, 2027');
    expect(updateAgreementVersion).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve version' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(updateAgreementVersion).toHaveBeenCalledWith('t', 'a', 'v2', {
      version: 3,
      approvalStatus: 'APPROVED',
    });
  });

  it.each([
    ['has an end date', { effectiveTo: '2027-03-01T00:00:00.000Z' }],
    ['is itself a draft', { approvalStatus: 'DRAFT' as const }],
    ['starts later', { effectiveFrom: '2028-01-01T00:00:00.000Z' }],
  ])('mentions no earlier version when the other one %s', (_, change) => {
    showAgreement({ versions: [{ ...openEnded, ...change }, draft] });
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[0]!);
    expect(screen.getByRole('dialog')).not.toHaveTextContent('has no end date');
  });

  it('follows the same rules for a commercial rule version', async () => {
    updateCommercialRuleVersion.mockResolvedValue({});
    const definition = {
      combinator: 'AND',
      conditions: [
        { field: 'amount', operator: 'gte', value: 100 },
        { field: 'region', operator: 'eq', value: 'KSA' },
      ],
    };
    const temporary = { ...draft, effectiveTo: '2027-08-31T00:00:00.000Z' };
    const ruleVersions = [openEnded, temporary].map((version) => ({
      ...version,
      definition,
      precedence: 1200,
      testResults: null,
    })) as unknown as CommercialRuleVersion[];
    const rule = (userId: string) => (
      <CommercialRuleWorkspace
        tenantId="t"
        initialRule={{
          id: 'r',
          name: 'Rule',
          type: 'ELIGIBILITY',
          version: 1,
          createdAt: '2027-01-01T00:00:00Z',
          versions: ruleVersions,
        }}
        members={[person('writer', 'ADMIN'), person('other', 'REVIEWER')]}
        currentRole="ADMIN"
        currentUserId={userId}
      />
    );
    show(rule('writer'));
    expect(approveButton()).toBeNull();
    expect(screen.getByText(/You edited this version/)).toBeInTheDocument();
    cleanup();

    show(rule('other'));
    expect(screen.getAllByText('amount is at least 100 and region is KSA')).toHaveLength(2);
    expect(screen.getAllByText(/Priority: 1,200/)).toHaveLength(2);
    fireEvent.click(approveButton()!);
    expect(screen.getByRole('dialog')).toHaveTextContent('It will end on May 31, 2027');
    // The new version has an end date, so the rule would then have none in force.
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /No version will be in force after Aug 31, 2027/,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve version' }));
    await waitFor(() => expect(updateCommercialRuleVersion).toHaveBeenCalledOnce());
  });
});

describe('agreement page', () => {
  it('shows days as they were entered, and the initiative a Reviewer cannot open', () => {
    showAgreement({ role: 'REVIEWER' });
    expect(screen.getByText(/Jun 1, 2027 – Open-ended · Launch in Jeddah/)).toBeInTheDocument();
  });

  it.each([
    ['Terminated', 'Terminate agreement', 'TERMINATED'],
    ['Expired', 'Mark as expired', 'EXPIRED'],
    ['Suspended', 'Suspend agreement', 'SUSPENDED'],
  ])('asks before moving to %s, with an optional reason', async (label, confirm, status) => {
    updateAgreement.mockResolvedValue({});
    showAgreement();
    fireEvent.click(screen.getByRole('button', { name: `Move to ${label}` }));
    expect(updateAgreement).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Reason (optional)'), { target: { value: 'Ended' } });
    fireEvent.click(screen.getByRole('button', { name: confirm }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(updateAgreement).toHaveBeenCalledWith('t', 'a', {
      version: 7,
      status,
      transitionReason: 'Ended',
    });
  });

  it('moves to a status that can be undone without asking', async () => {
    updateAgreement.mockRejectedValue(
      new ApiError({
        code: 'CONFLICT',
        message: 'Someone else changed this agreement.',
        reason: 'commercial.stale',
        correlation_id: 'c',
        retryable: false,
      }),
    );
    showAgreement({ status: 'CAPTURED' });
    fireEvent.click(screen.getByRole('button', { name: 'Move to In review' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed');
  });
});

describe('version dates', () => {
  it('says so before sending when the end is before the start', () => {
    showAgreement();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Effective to'), { target: { value: '2027-05-31' } });
    expect(screen.getByRole('alert')).toHaveTextContent("can't be before the start date");
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    expect(updateAgreementVersion).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Effective to'), { target: { value: '2027-06-01' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
