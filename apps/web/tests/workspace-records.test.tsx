import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useSyncExternalStore, type ReactNode } from 'react';
import { ToastProvider } from '@revn/ui';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import { InitiativeWorkspace } from '@/app/[locale]/(app)/initiatives/[initiativeId]/InitiativeWorkspace';
import { InitiativesContent } from '@/app/[locale]/(app)/initiatives/InitiativesContent';
import { ReviewWorkspace } from '@/app/[locale]/(app)/reviews/[reviewId]/ReviewWorkspace';
import { ReviewsContent } from '@/app/[locale]/(app)/reviews/ReviewsContent';
import { OutcomeWorkspace } from '@/app/[locale]/(app)/evidence-outcomes/[outcomeId]/OutcomeWorkspace';
import { tomorrowIn } from '@/src/lib/format/tomorrow';
import { ApiError } from '@/src/lib/api/error';
import type { Action } from '@/src/lib/actions/types';
import type { Decision } from '@/src/lib/decisions/types';
import type { Evidence } from '@/src/lib/evidence/types';
import type { Initiative } from '@/src/lib/initiatives/types';
import type { MemberSummary } from '@/src/lib/members/types';
import type { Outcome } from '@/src/lib/outcomes/types';
import type { Review } from '@/src/lib/reviews/types';
import type { MembershipRole } from '@/src/lib/tenant/types';

// Every call to the API is a mock: these tests cover what the pages offer,
// show and send, not whether the API accepts it.
const api = vi.hoisted(() => ({
  updateInitiative: vi.fn(),
  createReview: vi.fn(),
  updateReview: vi.fn(),
  updateDecision: vi.fn(),
  updateAction: vi.fn(),
  updateOutcome: vi.fn(),
  createEvidence: vi.fn(),
  replaceEvidence: vi.fn(),
  uploadEvidenceFile: vi.fn(),
}));
// Stands in for `useTransition` around the router: a refresh that is still on
// its way until `arrive()` is called.
const refresh = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { pending: false, start: () => set(true), arrive: () => set(false), listeners };
  function set(pending: boolean) {
    state.pending = pending;
    listeners.forEach((listener) => listener());
  }
  return state;
});

vi.mock('@/src/lib/initiatives/client', () => ({
  createInitiative: vi.fn(),
  createMilestone: vi.fn(),
  updateMilestone: vi.fn(),
  updateInitiative: api.updateInitiative,
}));
vi.mock('@/src/lib/reviews/client', () => ({
  createReview: api.createReview,
  updateReview: api.updateReview,
}));
vi.mock('@/src/lib/decisions/client', () => ({
  createDecisionForReview: vi.fn(),
  updateDecision: api.updateDecision,
}));
vi.mock('@/src/lib/actions/client', () => ({
  createActionForInitiative: vi.fn(),
  createActionForReview: vi.fn(),
  updateAction: api.updateAction,
}));
vi.mock('@/src/lib/outcomes/client', () => ({ updateOutcome: api.updateOutcome }));
vi.mock('@/src/lib/contributions/client', () => ({ createContribution: vi.fn() }));
vi.mock('@/src/lib/evidence/client', () => ({
  createEvidence: api.createEvidence,
  replaceEvidence: api.replaceEvidence,
  uploadEvidenceFile: api.uploadEvidenceFile,
  downloadEvidenceFile: vi.fn(),
}));
vi.mock('@/src/lib/use-refresh', () => ({
  useRefresh: () => [
    useSyncExternalStore(
      (listener) => {
        refresh.listeners.add(listener);
        return () => refresh.listeners.delete(listener);
      },
      () => refresh.pending,
    ),
    refresh.start,
  ],
}));
vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const page = (ui: ReactNode, locale: 'en' | 'ar' = 'en') => (
  <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en}>
    <ToastProvider>{ui}</ToastProvider>
  </NextIntlClientProvider>
);
const show = (ui: ReactNode, locale: 'en' | 'ar' = 'en') => render(page(ui, locale));

const person = (id: string, name: string, role: MembershipRole, status = 'ACTIVE') =>
  ({ id, name, email: `${id}@example.test`, role, status }) as MemberSummary;
const members = [
  person('olga', 'Olga Owner', 'OWNER'),
  person('adam', 'Adam Admin', 'ADMIN'),
  person('mona', 'Mona Manager', 'MANAGER'),
  person('rami', 'Rami Reviewer', 'REVIEWER'),
  person('lena', 'Lena Left', 'MANAGER', 'REMOVED'),
];

const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const dialog = () => within(screen.getAllByRole('dialog').at(-1)!);
/** Radix keeps a hidden native select in step with each picker inside a form. */
const nativeSelect = (label: string | RegExp) =>
  dialog().getByLabelText(label).parentElement!.querySelector('select')!;
const optionsOf = (label: string | RegExp) =>
  [...nativeSelect(label).options].map((option) => option.textContent).filter(Boolean);
/** Lines are split into isolated parts, so match what the whole line reads. */
const line = (text: string) =>
  screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === text);
/** The value next to a label in a list of facts. */
const fact = (label: string) =>
  screen.getByText(label, { selector: 'dt' }).nextElementSibling!.textContent;

beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
  refresh.pending = false;
});

const action = (fields: Partial<Action> = {}) =>
  ({
    id: 'act-1',
    version: 5,
    title: 'Send the price list',
    status: 'OPEN',
    assigneeUserId: 'mona',
    assigneeExternalName: null,
    dueDate: null,
    blockerReason: null,
    completionNote: null,
    ...fields,
  }) as Action;

describe('initiative page', () => {
  const initiative = (fields: Partial<Initiative> = {}) =>
    ({
      id: 'init-1',
      partnershipId: 's1',
      version: 3,
      objective: 'Launch the bundle',
      stage: 'ACTIVE',
      health: null,
      visibility: 'PRIVATE',
      ownerId: 'lena',
      startDate: '2027-01-01T00:00:00.000Z',
      targetDate: '2027-02-01T00:00:00.000Z',
      successMeasure: null,
      completionDisposition: null,
      remainingActionsTreatment: null,
      completionOverrideReason: null,
      lastTransitionReason: null,
      completedAt: null,
      milestones: [],
      actions: [action()],
      ...fields,
    }) as Initiative;
  const ui = (fields?: Partial<Initiative>, role: MembershipRole = 'OWNER') => (
    <InitiativeWorkspace
      tenantId="t"
      initialInitiative={initiative(fields)}
      partnerName="Alpha"
      members={members}
      currentRole={role}
    />
  );

  it('asks before cancelling, and sends the reason', async () => {
    show(ui());
    click('Mark as Cancelled');
    expect(api.updateInitiative).not.toHaveBeenCalled();
    expect(dialog().getByText(/“Launch the bundle” will be closed/)).toBeInTheDocument();
    fireEvent.change(dialog().getByLabelText('Reason (optional)'), {
      target: { value: 'Partner withdrew' },
    });
    fireEvent.click(dialog().getByRole('button', { name: 'Cancel initiative' }));
    await waitFor(() =>
      expect(api.updateInitiative).toHaveBeenCalledWith('t', 'init-1', {
        version: 3,
        stage: 'CANCELLED',
        lastTransitionReason: 'Partner withdrew',
      }),
    );
  });

  it('keeps stage buttons busy until the new data has arrived', async () => {
    api.updateInitiative.mockResolvedValue({});
    show(ui());
    click('Mark as Blocked');
    await waitFor(() => expect(refresh.pending).toBe(true));
    expect(button('Mark as Blocked')).toBeDisabled();
    refresh.arrive();
    await waitFor(() => expect(button('Mark as Blocked')).toBeEnabled());
  });

  it('says why the API refused, in Arabic, in an alert', async () => {
    api.updateInitiative.mockRejectedValue(
      new ApiError({ code: 'X', message: 'raw', correlation_id: 'c', retryable: false }),
    );
    show(ui(), 'ar');
    click(/معطَّلة/);
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.initiatives.genericError);
  });

  it('sets, keeps and clears dates in the edit form', async () => {
    show(ui());
    click('Edit');
    expect(dialog().getByLabelText('Start date')).toHaveValue('2027-01-01');
    fireEvent.change(dialog().getByLabelText('Start date'), { target: { value: '2027-01-15' } });
    fireEvent.change(dialog().getByLabelText('Target date'), { target: { value: '' } });
    click('Save');
    await waitFor(() => expect(api.updateInitiative).toHaveBeenCalledOnce());
    expect(api.updateInitiative.mock.calls[0]![2]).toMatchObject({
      version: 3,
      startDate: '2027-01-15T00:00:00.000Z',
      targetDate: null,
    });
  });

  it('ignores openers while refreshing, without disabling them, so focus can return', async () => {
    api.updateInitiative.mockResolvedValue({});
    show(ui());
    click('Mark as Blocked');
    await waitFor(() => expect(refresh.pending).toBe(true));
    const edit = screen.getByRole('button', { name: 'Edit' });
    expect(edit).toHaveAttribute('aria-disabled', 'true');
    expect(edit).toBeEnabled();
    fireEvent.click(edit);
    expect(screen.queryByRole('dialog')).toBeNull();
    refresh.arrive();
    await waitFor(() => expect(edit).not.toHaveAttribute('aria-disabled'));
    fireEvent.click(edit);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('isolates an English name from the date beside it on an Arabic page', () => {
    show(ui({ actions: [action({ dueDate: '2027-01-04T00:00:00Z' })] }), 'ar');
    const name = screen.getByText('Mona Manager', { selector: 'bdi' });
    expect(name.nextElementSibling?.tagName).toBe('BDI');
  });

  it('starts an open edit form again when newer data arrives', () => {
    const { rerender } = show(ui());
    click('Edit');
    rerender(page(ui({ version: 4, objective: 'Changed by a colleague' })));
    expect(dialog().getByLabelText('Objective')).toHaveValue('Changed by a colleague');
  });

  it('names an owner who left, keeps them selected, and offers only active members', () => {
    show(ui());
    expect(fact('Owner')).toBe('Lena Left');
    click('Edit');
    expect(optionsOf('Owner')).toContain('Lena Left (no longer active)');
    expect(nativeSelect('Owner')).toHaveValue('lena');
    cleanup();
    show(ui({ ownerId: 'olga' }));
    click('Edit');
    expect(optionsOf('Owner')).not.toContain('Lena Left (no longer active)');
  });

  it.each(['COMPLETED', 'CANCELLED'] as const)(
    'closes a %s initiative to everything new',
    (stage) => {
      show(
        ui({
          stage,
          milestones: [
            { id: 'm', title: 'Sign', targetDate: '2027-01-01', ownerId: null, completedAt: null },
          ] as Initiative['milestones'],
          actions: [action(), action({ id: 'act-2', title: 'Old task', status: 'DONE' })],
        }),
      );
      for (const name of ['Edit', 'Add milestone', 'Add action', 'Complete', /^Mark as/]) {
        expect(button(name)).toBeNull();
      }
      expect(button('Update: Send the price list')).toBeInTheDocument();
      expect(button('Update: Old task')).toBeNull();
      expect(screen.getByText(/This initiative is closed/)).toBeInTheDocument();
    },
  );

  it('shows how it was completed, why, and what done means for a milestone', () => {
    show(
      ui({
        stage: 'COMPLETED',
        completedAt: '2027-02-02T10:00:00.000Z',
        completionDisposition: 'PARTIALLY_ACHIEVED',
        remainingActionsTreatment: 'LEAVE_OPEN',
        completionOverrideReason: 'Legal will follow up',
        lastTransitionReason: 'Budget ended',
        milestones: [
          {
            id: 'm',
            title: 'Sign',
            targetDate: '2027-01-01T00:00:00Z',
            ownerId: null,
            completionRule: 'Both sides signed',
            completedAt: null,
          },
        ] as Initiative['milestones'],
      }),
    );
    expect(fact('Result')).toBe('Partially achieved');
    expect(fact('Remaining open actions')).toBe('Leave remaining actions open');
    expect(fact('Reason for completing with a blocked action')).toBe('Legal will follow up');
    expect(fact('Reason for the last stage change')).toBe('Budget ended');
    expect(line('Completion rule: Both sides signed')).toBeInTheDocument();
  });

  it('shows the success measure as fields, whatever shape it was saved in', () => {
    show(ui({ successMeasure: { type: 'Revenue', target: 1250000, unit: 'SAR' } }));
    expect(screen.getByText('1,250,000')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('{');
    cleanup();
    show(ui({ successMeasure: {} }));
    expect(screen.queryByText('Success measure')).toBeNull();
    cleanup();
    show(ui({ successMeasure: { type: { nested: true }, unit: 'SAR' } }));
    expect(document.body.textContent).not.toContain('[object');
  });

  it('asks before cancelling an action', async () => {
    show(ui());
    click('Update: Send the price list');
    fireEvent.click(dialog().getByRole('button', { name: 'Mark as Cancelled' }));
    expect(api.updateAction).not.toHaveBeenCalled();
    fireEvent.click(dialog().getByRole('button', { name: 'Cancel action' }));
    await waitFor(() =>
      expect(api.updateAction).toHaveBeenCalledWith('t', 'act-1', {
        version: 5,
        status: 'CANCELLED',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('mirrors the back arrow for Arabic', () => {
    show(ui(), 'ar');
    const back = screen.getByRole('button', { name: ar.initiatives.backButton });
    expect(back.querySelector('svg')).toHaveClass('rtl:rotate-180');
  });
});

describe('long lists', () => {
  it('shows 50 rows at a time', () => {
    const initiatives = Array.from({ length: 60 }, (_, i) => ({
      id: `i${i}`,
      objective: `Objective ${i}`,
      stage: 'DRAFT',
    })) as Initiative[];
    show(
      <InitiativesContent
        tenantId="t"
        initialInitiatives={initiatives}
        partnerships={[]}
        partners={[]}
        members={members}
        currentRole="OWNER"
      />,
    );
    expect(screen.getAllByRole('row')).toHaveLength(51);
    click('Show more (10 left)');
    expect(screen.getAllByRole('row')).toHaveLength(61);
  });
});

describe('review page', () => {
  const decision = (fields: Partial<Decision> = {}) =>
    ({
      id: 'd1',
      version: 2,
      type: null,
      rationale: `Extend the pilot.\n${'Because it works. '.repeat(40)}The end.`,
      alternatives: 'Stop now',
      impact: null,
      deciderId: 'mona',
      effectiveDate: '2027-01-01T00:00:00Z',
      status: 'PENDING_APPROVAL',
      approvedById: null,
      approvalNote: null,
      decidedAt: null,
      createdById: 'mona',
      contentEditorIds: ['mona'],
      ...fields,
    }) as Decision;
  const review = (fields: Partial<Review> = {}) =>
    ({
      id: 'rev-1',
      partnershipId: 's1',
      version: 7,
      stage: 'IN_PROGRESS',
      period: 'Q1',
      scheduledFor: '2027-01-10T00:00:00.000Z',
      ownerId: null,
      participantUserIds: ['mona', 'lena'],
      notes: null,
      notesClassification: 'INTERNAL',
      snapshot: null,
      snapshotAt: null,
      nextReviewAt: null,
      decisions: [decision()],
      actions: [],
      ...fields,
    }) as Review;
  const ui = (fields?: Partial<Review>, role: MembershipRole = 'OWNER', userId = 'olga') => (
    <ReviewWorkspace
      tenantId="t"
      initialReview={review(fields)}
      partnerName="Alpha"
      members={members}
      currentRole={role}
      currentUserId={userId}
    />
  );

  it.each([
    ['Approve', 'APPROVED'],
    ['Reject', 'REJECTED'],
  ])('repeats the whole decision before it can be settled: %s', async (name, status) => {
    show(ui());
    click(name);
    expect(api.updateDecision).not.toHaveBeenCalled();
    expect(dialog().getByText(/Extend the pilot[\s\S]*The end\./)).toBeInTheDocument();
    expect(dialog().getByText('Stop now')).toBeInTheDocument();
    fireEvent.change(dialog().getByLabelText('Note (optional)'), { target: { value: 'Seen' } });
    fireEvent.click(dialog().getByRole('button', { name }));
    await waitFor(() =>
      expect(api.updateDecision).toHaveBeenCalledWith('t', 'd1', {
        version: 2,
        status,
        approvalNote: 'Seen',
      }),
    );
  });

  it.each([
    ['created it', { createdById: 'olga', contentEditorIds: [] }],
    ['edited it', { contentEditorIds: ['mona', 'olga'] }],
  ])('lets someone who %s withdraw it but not approve it, and says why', async (_, fields) => {
    show(ui({ decisions: [decision(fields)] }));
    expect(button('Approve')).toBeNull();
    expect(button('Reject')).toBeNull();
    expect(screen.getByText(/someone else has to approve it/)).toBeInTheDocument();
    click('Withdraw');
    expect(dialog().getByText(/recorded as rejected/)).toBeInTheDocument();
    fireEvent.click(dialog().getByRole('button', { name: 'Withdraw' }));
    await waitFor(() =>
      expect(api.updateDecision).toHaveBeenCalledWith(
        't',
        'd1',
        expect.objectContaining({ status: 'REJECTED' }),
      ),
    );
  });

  it('shows who settled a decision and their note', () => {
    show(
      ui({
        decisions: [
          decision({
            status: 'APPROVED',
            approvedById: 'lena',
            approvalNote: 'Within budget',
            decidedAt: '2027-01-12T09:00:00Z',
          }),
        ],
      }),
    );
    expect(line('Approved by: Lena Left · Jan 12, 2027')).toBeInTheDocument();
    expect(line('Note: Within budget')).toBeInTheDocument();
  });

  it('saves notes with their classification', async () => {
    show(ui());
    click('Add notes');
    fireEvent.change(dialog().getByLabelText('Notes'), { target: { value: 'Agreed on price' } });
    fireEvent.change(nativeSelect('Classification'), { target: { value: 'SHAREABLE' } });
    click('Save');
    await waitFor(() =>
      expect(api.updateReview).toHaveBeenCalledWith('t', 'rev-1', {
        version: 7,
        notes: 'Agreed on price',
        notesClassification: 'SHAREABLE',
      }),
    );
  });

  it('shows notes to an Executive without letting them edit', () => {
    show(ui({ notes: 'Agreed on price', notesClassification: 'SHAREABLE' }, 'EXECUTIVE'));
    expect(screen.getByText('Agreed on price')).toBeInTheDocument();
    expect(screen.getByText('Shareable')).toBeInTheDocument();
    expect(button('Edit notes')).toBeNull();
    expect(button('Edit')).toBeNull();
  });

  it('edits participants, keeping one who has left until they are removed', async () => {
    show(ui());
    expect(fact('Participants')).toBe('Mona Manager and Lena Left');
    click('Edit');
    expect(dialog().getByLabelText(/^Lena Left/)).toBeChecked();
    fireEvent.click(dialog().getByLabelText(/^Lena Left/));
    fireEvent.click(dialog().getByLabelText('Adam Admin'));
    fireEvent.change(dialog().getByLabelText(/^Period/), { target: { value: '' } });
    click('Save');
    await waitFor(() =>
      expect(api.updateReview).toHaveBeenCalledWith('t', 'rev-1', {
        version: 7,
        scheduledFor: '2027-01-10T00:00:00.000Z',
        period: null,
        ownerId: null,
        participantUserIds: ['mona', 'adam'],
      }),
    );
  });

  it('closes a completed review to everything new', () => {
    show(ui({ stage: 'COMPLETED', notes: 'Done', decisions: [], actions: [action()] }));
    for (const name of ['Edit', 'Edit notes', 'Add decision', 'Add action']) {
      expect(button(name)).toBeNull();
    }
    expect(button('Update: Send the price list')).toBeInTheDocument();
  });

  it('counts what stands in the way of completing', () => {
    show(ui({ decisions: [decision()], actions: [action(), action({ id: 'act-2' })] }));
    click('Move to Completed');
    expect(dialog().getByText('1 decision still needs approval')).toBeInTheDocument();
    expect(dialog().getByText('2 follow-up actions are still open')).toBeInTheDocument();
    expect(dialog().getByLabelText('Next review')).toHaveAttribute(
      'min',
      tomorrowIn('Asia/Riyadh'),
    );
  });

  it('shows progress at review time in words, with links', () => {
    show(
      ui({
        snapshotAt: '2027-01-09T00:00:00Z',
        snapshot: {
          partnership: { stage: 'AT_RISK', health: null, nextReviewAt: '2027-03-01T00:00:00Z' },
          initiatives: [
            { id: 'i9', objective: 'Launch the bundle', stage: 'ACTIVE', health: 'CRITICAL' },
          ],
        },
      }),
    );
    expect(fact('Partnership stage')).toBe('At risk');
    expect(fact('Partnership health')).toBe('Not assessed');
    expect(screen.getByText('Mar 1, 2027')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Launch the bundle' });
    expect(link).toHaveAttribute('href', '/initiatives/i9');
    expect(link.closest('li')).toHaveTextContent('Launch the bundle · Active · Critical');
    expect(document.body.textContent).not.toContain('{');
  });

  it.each([{}, { partnership: null }, { partnership: { stage: 'GONE' }, initiatives: [{}] }])(
    'copes with an old or partial record of progress: %j',
    (snapshot) => {
      show(ui({ snapshot, snapshotAt: null }));
      expect(fact('Partnership stage')).toBe('—');
    },
  );

  it('schedules a review with its participants', async () => {
    api.createReview.mockResolvedValue({ review: { id: 'new' } });
    show(
      <ReviewsContent
        tenantId="t"
        initialReviews={[]}
        partnerships={[{ id: 's1', partnerId: 'p1' }] as never}
        partners={[{ id: 'p1', displayName: 'Alpha' }] as never}
        members={members}
        currentRole="OWNER"
      />,
    );
    click('New review');
    expect(dialog().queryByLabelText(/^Lena Left/)).toBeNull();
    fireEvent.change(nativeSelect('Partnership'), { target: { value: 's1' } });
    fireEvent.change(dialog().getByLabelText('Scheduled for'), { target: { value: '2027-04-01' } });
    fireEvent.click(dialog().getByLabelText('Mona Manager'));
    click('Create');
    await waitFor(() => expect(api.createReview).toHaveBeenCalledOnce());
    expect(api.createReview.mock.calls[0]![1]).toMatchObject({
      partnershipId: 's1',
      participantUserIds: ['mona'],
    });
  });
});

describe('outcome page', () => {
  const evidence = (fields: Partial<Evidence> = {}) =>
    ({
      id: 'e1',
      source: 'CRM export',
      storageKey: null,
      fileName: null,
      observedAt: '2027-01-01T00:00:00Z',
      classification: 'INTERNAL',
      replacesEvidenceId: null,
      createdById: 'mona',
      ...fields,
    }) as Evidence;
  const outcome = (fields: Partial<Outcome> = {}) =>
    ({
      id: 'o1',
      version: 9,
      type: 'Revenue',
      claimedResult: 'Sold more',
      value: '1250000.5',
      unit: 'SAR',
      period: null,
      status: 'SUBMITTED',
      verifierId: 'rami',
      submittedById: 'mona',
      verifiedById: null,
      verifiedAt: null,
      verifierDisposition: null,
      rejectionReason: null,
      createdById: 'mona',
      contentEditorIds: ['mona'],
      contributions: [],
      evidence: [evidence()],
      ...fields,
    }) as Outcome;
  const ui = (fields?: Partial<Outcome>, role: MembershipRole = 'OWNER', userId = 'olga') => (
    <OutcomeWorkspace
      tenantId="t"
      initialOutcome={outcome(fields)}
      partnerName="Alpha"
      members={members}
      currentRole={role}
      currentUserId={userId}
    />
  );

  it.each([
    ['edited it', { contentEditorIds: ['mona', 'olga'] }],
    ['submitted it', { submittedById: 'olga' }],
    ['supplied evidence', { evidence: [evidence({ createdById: 'olga' })] }],
    ['supplied a contribution', { contributions: [{ id: 'c', createdById: 'olga' }] }],
  ])('offers no verification to someone who %s, and says why', (_, fields) => {
    show(ui(fields as Partial<Outcome>));
    for (const name of ['Verify', 'Reject', 'Request more evidence'])
      expect(button(name)).toBeNull();
    expect(screen.getByText(/someone else has to verify it/)).toBeInTheDocument();
  });

  it('lets someone independent verify, and rejects only with a reason', async () => {
    show(ui());
    expect(button('Verify')).toBeInTheDocument();
    expect(screen.queryByText(/someone else has to verify it/)).toBeNull();
    click('Reject');
    const confirm = dialog().getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog().getByLabelText('Reason'), { target: { value: 'Wrong period' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(api.updateOutcome).toHaveBeenCalledOnce());
    expect(api.updateOutcome.mock.calls[0]).toEqual([
      't',
      'o1',
      { version: 9, status: 'REJECTED', rejectionReason: 'Wrong period' },
    ]);
  });

  it('offers only independent, active people as verifier', () => {
    show(ui({ status: 'DRAFT', verifierId: null, submittedById: null }, 'ADMIN', 'adam'));
    click('Submit for verification');
    expect(optionsOf('Verifier')).toEqual([
      'Select a verifier',
      'Olga Owner · Owner',
      'Rami Reviewer · Reviewer',
    ]);
  });

  it.each([
    ['SUBMITTED', /locked while this outcome is being reviewed/],
    ['VERIFIED', /is verified, so its evidence/],
    ['REJECTED', /is closed, so its evidence/],
  ] as const)('locks the proof of a %s outcome and says so', (status, note) => {
    show(ui({ status }));
    for (const name of ['Add evidence', 'Add contribution', 'Replace']) {
      expect(button(name)).toBeNull();
    }
    expect(screen.queryByLabelText('Upload file')).toBeNull();
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it.each(['DRAFT', 'VERIFICATION_REQUIRED'] as const)(
    'opens the proof of a %s outcome',
    (status) => {
      show(ui({ status }));
      for (const name of ['Add evidence', 'Add contribution', 'Replace']) {
        expect(button(name)).toBeInTheDocument();
      }
      expect(screen.getByLabelText('Upload file')).toBeInTheDocument();
      expect(screen.queryByText(/locked/)).toBeNull();
    },
  );

  it('names who verified it, and who was asked when that was someone else', () => {
    const verified = { status: 'VERIFIED', verifiedAt: '2027-01-20T09:00:00Z' } as const;
    show(ui({ ...verified, verifiedById: 'adam' }));
    expect(fact('Verified by')).toBe('Adam Admin · Jan 20, 2027');
    expect(fact('Asked to verify')).toBe('Rami Reviewer');
    cleanup();
    show(ui({ ...verified, verifiedById: 'rami' }));
    expect(fact('Verified by')).toBe('Rami Reviewer · Jan 20, 2027');
    expect(screen.queryByText('Asked to verify')).toBeNull();
    cleanup();
    show(ui({ ...verified, verifiedById: null }));
    expect(screen.queryByText('Verified by')).toBeNull();
    expect(fact('Asked to verify')).toBe('Rami Reviewer');
  });

  it('marks replaced evidence and shows what replaced it', () => {
    show(
      ui({
        status: 'DRAFT',
        evidence: [
          evidence(),
          evidence({ id: 'e2', source: 'Signed invoice', replacesEvidenceId: 'e1' }),
        ],
      }),
    );
    expect(screen.getByText('Replaced by: Signed invoice')).toBeInTheDocument();
    expect(screen.getAllByText('Replaced')).toHaveLength(1);
    // Only the newest version can be replaced or given a file.
    expect(screen.getAllByRole('button', { name: 'Replace' })).toHaveLength(1);
    expect(screen.getAllByLabelText('Upload file')).toHaveLength(1);
  });

  it('replaces evidence with a new version, and says what happened to its file', async () => {
    api.replaceEvidence.mockResolvedValue({ evidence: { id: 'e2' } });
    api.uploadEvidenceFile.mockRejectedValue(
      new ApiError({
        code: 'BAD_REQUEST',
        message: 'This file is empty.',
        reason: 'evidence.fileEmpty',
        correlation_id: 'c',
        retryable: false,
      }),
    );
    show(ui({ status: 'DRAFT' }));
    click('Replace');
    fireEvent.change(dialog().getByLabelText('Source'), { target: { value: 'Signed invoice' } });
    fireEvent.change(dialog().getByLabelText('Observed date'), { target: { value: '2027-01-05' } });
    fireEvent.change(dialog().getByLabelText('File'), {
      target: { files: [new File([], 'a.pdf')] },
    });
    fireEvent.click(dialog().getByRole('button', { name: 'Replace' }));
    expect(await dialog().findByRole('alert')).toHaveTextContent(
      'The evidence was saved, but the file was not. This file is empty.',
    );
    fireEvent.click(dialog().getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(api.uploadEvidenceFile).toHaveBeenCalledTimes(2));
    expect(api.replaceEvidence).toHaveBeenCalledOnce();
    expect(api.replaceEvidence).toHaveBeenCalledWith('t', 'e1', {
      source: 'Signed invoice',
      observedAt: '2027-01-05T00:00:00.000Z',
      classification: 'INTERNAL',
    });
    expect(api.createEvidence).not.toHaveBeenCalled();
  });

  it('shows a contribution in full and the value in the reader’s format', () => {
    const narrative = `First line\n${'More detail. '.repeat(60)}Last words`;
    const contributions = [
      {
        id: 'c',
        type: 'Referral',
        narrative,
        actorId: 'lena',
        observedAt: '2027-01-01T00:00:00Z',
        classification: 'SHAREABLE',
        createdById: 'mona',
      },
    ] as Outcome['contributions'];
    show(ui({ contributions }));
    const text = screen.getByText(/First line[\s\S]*Last words/);
    expect(text.closest('.truncate')).toBeNull();
    expect(line('Referral · Lena Left · Jan 1, 2027 · Shareable')).toBeInTheDocument();
    expect(fact('Value')).toBe('1,250,000.5 SAR');
  });
});
