import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { ToastProvider } from '@revn/ui';
import messages from '../messages/en.json';
import { PartnershipsContent } from '@/app/[locale]/(app)/partnerships/PartnershipsContent';
import { AuditContent } from '@/app/[locale]/(app)/audit/AuditContent';
import { WorkspaceErrorScreen } from '@/src/components/WorkspaceErrorScreen';
import { LocaleSwitcherLink } from '@/src/components/LocaleSwitcherLink';
import type { Partner } from '@/src/lib/partners/types';
import type { AuditEvent } from '@/src/lib/audit/types';

const updatePartner = vi.fn();
const updatePartnership = vi.fn();
const createPartnership = vi.fn();
const listAuditEvents = vi.fn();
const routerRefresh = vi.fn();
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
  auditExportUrl: (_tenant: string, filters: object) => `/export?${JSON.stringify(filters)}`,
}));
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
  vi.clearAllMocks();
  query = '';
});

describe('partner and partnership forms', () => {
  const page = (partnerships: unknown[] = []) =>
    show(
      <PartnershipsContent
        tenantId="t"
        initialPartners={[partner('a', 'Alpha'), partner('b', 'Beta')]}
        initialPartnerships={partnerships as never}
        members={[{ id: 'u1', name: 'Owner', email: 'o@example.test', role: 'OWNER' }] as never}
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

describe('audit search', () => {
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
    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'typed_only' } });
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    await waitFor(() => expect(listAuditEvents).toHaveBeenLastCalledWith('t', { cursor: 'first' }));
    expect(screen.getByRole('link', { name: /export/i }).getAttribute('href')).not.toContain(
      'typed_only',
    );

    await waitFor(() => expect(screen.getByRole('button', { name: /search/i })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText(/^to$/i), { target: { value: '2026-12-23' } });
    fireEvent.click(screen.getByRole('button', { name: /search/i }));
    await waitFor(() =>
      expect(listAuditEvents).toHaveBeenLastCalledWith('t', {
        action: 'typed_only',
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

describe('error screen', () => {
  it('asks the server again, not just the browser', () => {
    const reset = vi.fn();
    show(<WorkspaceErrorScreen reset={reset} />);
    fireEvent.click(screen.getByRole('button'));
    expect(routerRefresh).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
  });
});
