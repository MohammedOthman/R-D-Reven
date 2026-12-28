import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { ToastProvider } from '@revn/ui';
import messages from '../messages/en.json';
import { PartnershipsContent } from '@/app/[locale]/(app)/partnerships/PartnershipsContent';
import { AuditContent } from '@/app/[locale]/(app)/audit/AuditContent';
import { AccessPausedNotice } from '@/src/components/AccessPausedNotice';
import { DownloadButton } from '@/src/components/DownloadButton';
import { WorkspaceErrorScreen } from '@/src/components/WorkspaceErrorScreen';
import { LocaleSwitcherLink } from '@/src/components/LocaleSwitcherLink';
import type { Partner } from '@/src/lib/partners/types';
import type { AuditEvent } from '@/src/lib/audit/types';
import { pickableMembers, type MemberSummary } from '@/src/lib/members/types';
import { ApiError } from '@/src/lib/api/error';

const updatePartner = vi.fn();
const updatePartnership = vi.fn();
const createPartnership = vi.fn();
const listAuditEvents = vi.fn();
const downloadAuditExport = vi.fn();
const routerRefresh = vi.fn();
const signOut = vi.fn();

let query = '';

vi.mock('@/src/lib/partners/client', () => ({
  createPartner: vi.fn(),
  updatePartner: (...args: unknown[]) => updatePartner(...args),
}));
vi.mock('@/src/lib/partnerships/client', () => ({
  createPartnership: (...args: unknown[]) => createPartnership(...args),
  updatePartnership: (...args: unknown[]) => updatePartnership(...args),
}));
vi.mock('@/src/lib/audit/client', () => ({
  listAuditEvents: (...args: unknown[]) => listAuditEvents(...args),
  downloadAuditExport: (...args: unknown[]) => downloadAuditExport(...args),
}));
vi.mock('@/src/lib/auth/client', () => ({ signOut: () => signOut() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query) }));
vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  usePathname: () => '/reset-password',
  useRouter: () => ({
    refresh: (...args: unknown[]) => routerRefresh(...args),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

const show = (ui: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ToastProvider>{ui}</ToastProvider>
    </NextIntlClientProvider>,
  );

const partner = (id: string, name: string) =>
  ({
    id,
    version: 1,
    legalName: `${name} LLC`,
    displayName: name,
    segment: `${name} segment`,
    domains: [`${name.toLowerCase()}.example`],
    status: 'ACTIVE',
  }) as unknown as Partner;

const partnership = {
  id: 's1',
  partnerId: 'a',
  version: 4,
  stage: 'PLANNING',
  ownerId: 'u1',
  sponsorId: null,
  motion: 'Resale',
  objective: 'Grow',
  cadence: 'Monthly',
  health: null,
  nextReviewAt: '2027-03-01T00:00:00.000Z',
};

beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
  query = '';
});

describe('partner and partnership forms', () => {
  const members: MemberSummary[] = [
    { id: 'u1', name: 'Olfat', email: 'o@example.test', role: 'OWNER', status: 'ACTIVE' },
    { id: 'u2', name: 'Lamia', email: 'l@example.test', role: 'MANAGER', status: 'REMOVED' },
    { id: 'u3', name: 'Hadi', email: 'h@example.test', role: 'MANAGER', status: 'SUSPENDED' },
  ];
  const page = (partnerships: unknown[] = []) =>
    show(
      <PartnershipsContent
        tenantId="t"
        initialPartners={[partner('a', 'Alpha'), partner('b', 'Beta')]}
        initialPartnerships={partnerships as never}
        members={members}
        currentRole="OWNER"
      />,
    );
  const openRow = (name: string, action: RegExp) =>
    fireEvent.click(
      within(screen.getByText(name).closest('tr')!).getByRole('button', { name: action }),
    );
  const fields = () =>
    ['Legal name', 'Display name', 'Segment', 'Domains'].map(
      (label) => (screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement).value,
    );

  it('always edits the partner that was clicked, never the previous one', async () => {
    updatePartner.mockResolvedValue({});
    page();
    openRow('Alpha', /edit/i);
    expect(fields()).toEqual(['Alpha LLC', 'Alpha', 'Alpha segment', 'alpha.example']);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The buttons ignore clicks until the refreshed data is on the page.
    await waitFor(() =>
      expect(document.querySelectorAll('button[aria-disabled="true"]')).toHaveLength(0),
    );

    openRow('Beta', /edit/i);
    expect(fields()).toEqual(['Beta LLC', 'Beta', 'Beta segment', 'beta.example']);
  });

  it('sends null for a cleared field, so the API removes it', async () => {
    updatePartnership.mockResolvedValue({});
    page([partnership]);
    openRow('Alpha', /relationship|manage/i);
    fireEvent.change(screen.getByLabelText(/objective/i), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/next review/i), { target: { value: '' } });
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    await waitFor(() => expect(updatePartnership).toHaveBeenCalledOnce());
    expect(updatePartnership.mock.calls[0]![2]).toMatchObject({
      version: 4,
      motion: 'Resale',
      objective: null,
      nextReviewAt: null,
    });
  });

  it('starts a partnership with only fields the API accepts on creation', async () => {
    createPartnership.mockResolvedValue({});
    page();
    openRow('Alpha', /relationship|start|manage/i);
    fireEvent.change(screen.getByLabelText(/next review/i), { target: { value: '2027-03-01' } });
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    await waitFor(() => expect(createPartnership).toHaveBeenCalledOnce());
    const body = createPartnership.mock.calls[0]![2];
    expect(body.nextReviewAt).toBe('2027-03-01T00:00:00.000Z');
    expect(body).not.toHaveProperty('health');
  });
});

describe('partnership stages', () => {
  const open = (stage: string, extra: object = {}) => {
    show(
      <PartnershipsContent
        tenantId="t"
        initialPartners={[partner('a', 'Alpha')]}
        initialPartnerships={[{ ...partnership, ...extra, stage }] as never}
        members={[
          { id: 'u1', name: 'Olfat', email: 'o', role: 'OWNER', status: 'ACTIVE' },
          { id: 'u2', name: 'Lamia', email: 'l', role: 'MANAGER', status: 'REMOVED' },
        ]}
        currentRole="OWNER"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Relationship' }));
  };

  it('asks before terminating, and sends the reason', async () => {
    updatePartnership.mockResolvedValue({});
    open('ACTIVE');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as Terminated' }));
    const dialog = screen.getByRole('dialog', { name: 'Terminate the partnership with Alpha?' });
    expect(dialog).toHaveTextContent("can't be reopened");
    const confirm = within(dialog).getByRole('button', { name: 'Terminate partnership' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Lost' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Once: the confirmation's submit must not also save the form behind it.
    expect(updatePartnership).toHaveBeenCalledOnce();
    expect(updatePartnership.mock.calls[0]![2]).toMatchObject({
      version: 4,
      stage: 'TERMINATED',
      transitionReason: 'Lost',
    });
  });

  it('asks before archiving, and changes nothing when cancelled', () => {
    open('TERMINATED');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as Archived' }));
    const dialog = screen.getByRole('dialog', { name: 'Archive the partnership with Alpha?' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Cancel' })[0]!);
    expect(updatePartnership).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Manage relationship' })).toBeInTheDocument();
  });

  it('keeps showing an owner who left, and says so', () => {
    open('ACTIVE', { ownerId: 'u2' });
    expect(screen.getByLabelText('Owner')).toHaveTextContent('Lamia (no longer active)');
    expect(screen.getByLabelText('Sponsor')).toHaveTextContent('None');
  });

  it('offers people who left only where they are already named', () => {
    const people = [
      { id: 'u1', status: 'ACTIVE' },
      { id: 'u2', status: 'REMOVED' },
      { id: 'u3', status: 'SUSPENDED' },
    ] as MemberSummary[];
    expect(pickableMembers(people, 'u2').map((m) => m.id)).toEqual(['u1', 'u2']);
    expect(pickableMembers(people, null).map((m) => m.id)).toEqual(['u1']);
  });
});

describe('partner list', () => {
  const list = (partners: Partner[]) =>
    show(
      <PartnershipsContent
        tenantId="t"
        initialPartners={partners}
        initialPartnerships={[]}
        members={[]}
        currentRole="OWNER"
      />,
    );

  it('opens the form from a link once, then drops the request from the URL', () => {
    query = 'create=partner&from=guide';
    window.history.replaceState(null, '', `/en/partnerships?${query}`);
    list([]);
    expect(screen.getByRole('dialog', { name: 'Add a partner' })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe('/en/partnerships?from=guide');
  });

  it('shows 50 partners at a time', () => {
    list(Array.from({ length: 60 }, (_, i) => partner(`p${i}`, `Partner${i}`)));
    expect(screen.getAllByRole('row')).toHaveLength(51);
    fireEvent.click(screen.getByRole('button', { name: 'Show more (10 left)' }));
    expect(screen.getAllByRole('row')).toHaveLength(61);
  });

  it('keeps the row busy until the new data is on the page', async () => {
    updatePartner.mockResolvedValue({});
    let arrive = () => {};
    routerRefresh.mockReturnValue(new Promise<void>((resolve) => (arrive = resolve)));
    list([partner('a', 'Alpha')]);
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(routerRefresh).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: 'Archive' })).toBeDisabled();
    // Not `disabled`, so that focus can return to it when a dialog closes.
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => arrive());
    expect(screen.getByRole('button', { name: 'Archive' })).toBeEnabled();
  });
});

describe('dialog focus', () => {
  it('returns to the button that opened the dialog, even while the page refreshes', async () => {
    updatePartner.mockResolvedValue({});
    routerRefresh.mockReturnValue(new Promise<void>(() => {}));
    show(
      <PartnershipsContent
        tenantId="t"
        initialPartners={[partner('a', 'Alpha')]}
        initialPartnerships={[]}
        members={[]}
        currentRole="OWNER"
      />,
    );
    const edit = screen.getByRole('button', { name: 'Edit' });
    edit.focus();
    fireEvent.click(edit);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(edit).toHaveFocus());
  });
});

describe('audit search', () => {
  it('names people who left', () => {
    const event = { id: 'e1', action: 'x', objectType: 'Partner', objectId: 'p', actorId: 'u2' };
    show(
      <AuditContent
        tenantId="t"
        initialEvents={[{ ...event, createdAt: '2026-12-23T00:00:00Z' }] as unknown as AuditEvent[]}
        initialNextCursor={null}
        members={[{ id: 'u2', name: 'Lamia', email: 'l', role: 'MANAGER', status: 'REMOVED' }]}
        currentRole="OWNER"
      />,
    );
    expect(screen.getByRole('cell', { name: 'Lamia (no longer active)' })).toBeInTheDocument();
  });

  it('pages and exports with the filters that were searched, not the ones being typed', async () => {
    const event = { id: 'e1', action: 'x', objectType: 'Partner', objectId: 'p', actorId: null };
    listAuditEvents.mockResolvedValue({ events: [], nextCursor: 'next' });
    show(
      <AuditContent
        tenantId="t"
        initialEvents={[{ ...event, createdAt: '2026-12-23T00:00:00Z' }] as unknown as AuditEvent[]}
        initialNextCursor="first"
        members={[]}
        currentRole="OWNER"
      />,
    );
    fireEvent.change(screen.getByLabelText('Record ID'), { target: { value: 'typed_only' } });
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    await waitFor(() => expect(listAuditEvents).toHaveBeenLastCalledWith('t', { cursor: 'first' }));
    downloadAuditExport.mockRejectedValue(
      new ApiError({
        code: 'UNPROCESSABLE_ENTITY',
        message: 'Too many events. Narrow the dates.',
        reason: 'audit.exportTooLarge',
        correlation_id: 'c',
        retryable: false,
      }),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /search/i })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /export/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Narrow the dates.');
    expect(downloadAuditExport).toHaveBeenCalledWith('t', {});

    await waitFor(() => expect(screen.getByRole('button', { name: /search/i })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText(/^to$/i), { target: { value: '2026-12-23' } });
    fireEvent.click(screen.getByRole('button', { name: /search/i }));
    await waitFor(() =>
      expect(listAuditEvents).toHaveBeenLastCalledWith('t', {
        objectId: 'typed_only',
        from: undefined,
        to: '2026-12-23T20:59:59.999Z',
      }),
    );
  });
});

describe('LocaleSwitcherLink', () => {
  it('keeps the token of an invitation or reset link', () => {
    query = 'token=abc123';
    show(<LocaleSwitcherLink />);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/reset-password?token=abc123');
  });
});

describe('a suspended member', () => {
  it('is told whom to ask, and can sign out', async () => {
    signOut.mockResolvedValue(undefined);
    show(<AccessPausedNotice organization="شركة الأفق" email="m@example.test" />);
    expect(screen.getByRole('heading')).toHaveTextContent('Your access is paused');
    expect(screen.getByText('شركة الأفق')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  });
});

describe('file downloads', () => {
  it('explains a refusal on the page instead of opening it in a tab', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ code: 'FORBIDDEN' }), { status: 403 })),
    );
    show(<DownloadButton path="/tenants/t/x.csv" fileName="x.csv" label="Export CSV" />);
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText("The file couldn't be downloaded")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('error screen', () => {
  it('asks the server again, not just the browser', () => {
    const reset = vi.fn();
    show(<WorkspaceErrorScreen reset={reset} />);
    fireEvent.click(screen.getByRole('button'));
    expect(routerRefresh).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
  });
});
