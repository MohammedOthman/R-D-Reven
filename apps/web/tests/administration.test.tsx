import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ToastProvider } from '@revn/ui';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import { AdministrationContent } from '@/app/[locale]/(app)/administration/AdministrationContent';
import { ApiError } from '@/src/lib/api/error';
import { ARABIC_API_ERRORS } from '@/src/lib/api/translate-error';
import type { Invitation, Member } from '@/src/lib/members/types';
import type { MembershipRole } from '@/src/lib/tenant/types';

const updateMember = vi.fn();
const createInvitation = vi.fn();
const revokeInvitation = vi.fn();
const refresh = vi.fn();

vi.mock('@/src/lib/members/client', () => ({
  updateMember: (...args: unknown[]) => updateMember(...args),
  createInvitation: (...args: unknown[]) => createInvitation(...args),
  revokeInvitation: (...args: unknown[]) => revokeInvitation(...args),
}));
vi.mock('@/src/i18n/navigation', () => ({
  useRouter: () => ({ refresh: (...args: unknown[]) => refresh(...args) }),
}));

const member = (id: string, name: string, role: MembershipRole, status = 'ACTIVE') =>
  ({
    id,
    role,
    status,
    createdAt: '2026-01-01T00:00:00Z',
    user: { id: `user-${id}`, name, email: `${id}@example.test` },
  }) as Member;

const invitation = (id: string, expiresAt: string): Invitation => ({
  id,
  email: `${id}@example.test`,
  role: 'MANAGER',
  expiresAt,
  createdAt: '2026-01-01T00:00:00Z',
});

const MEMBERS = [member('own', 'Olfat', 'OWNER'), member('man', 'Majed', 'MANAGER')];

const show = ({
  currentRole = 'OWNER',
  locale = 'en',
  invitations = [],
}: {
  currentRole?: MembershipRole;
  locale?: 'en' | 'ar';
  invitations?: Invitation[];
} = {}) =>
  render(
    <NextIntlClientProvider locale={locale} timeZone="UTC" messages={locale === 'ar' ? ar : en}>
      <ToastProvider>
        <AdministrationContent
          tenantId="t"
          initialMembers={MEMBERS}
          initialInvitations={invitations}
          currentRole={currentRole}
        />
      </ToastProvider>
    </NextIntlClientProvider>,
  );

const row = (text: string) => within(screen.getByText(text).closest('tr')!);
const optionsOf = (trigger: HTMLElement) => {
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return screen.getAllByRole('option').map((option) => option.textContent);
};

const apiError = (body: Partial<ApiError['body']>) =>
  new ApiError({ code: 'X', message: 'x', correlation_id: 'c', retryable: false, ...body });

beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
  // Radix Select asks for these; jsdom has neither.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});

describe('who can manage owners', () => {
  it('gives an Admin no way to change an Owner or to make one', () => {
    show({ currentRole: 'ADMIN' });
    expect(row('Olfat').queryByRole('combobox')).toBeNull();
    expect(row('Olfat').queryByRole('button')).toBeNull();
    expect(row('Olfat').getByText('Owner')).toBeInTheDocument();
    expect(optionsOf(row('Majed').getByRole('combobox'))).not.toContain('Owner');
  });

  it('does not offer Owner when an Admin invites', () => {
    show({ currentRole: 'ADMIN' });
    fireEvent.click(screen.getByRole('button', { name: 'Invite member' }));
    expect(optionsOf(screen.getByLabelText('Role'))).not.toContain('Owner');
  });

  it('lets an Owner do both', () => {
    show();
    expect(row('Olfat').getByRole('button', { name: 'Suspend' })).toBeEnabled();
    expect(optionsOf(row('Majed').getByRole('combobox'))).toContain('Owner');
  });
});

describe('ending someone’s access', () => {
  it.each([
    ['Suspend', 'Suspend Majed?', 'Suspend member', 'SUSPENDED'],
    ['Remove', 'Remove Majed?', 'Remove member', 'REMOVED'],
  ])('%s asks first', async (action, title, confirm, status) => {
    updateMember.mockResolvedValue({});
    show();
    fireEvent.click(row('Majed').getByRole('button', { name: action }));
    expect(updateMember).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog', { name: title }));
    fireEvent.click(dialog.getByRole('button', { name: confirm }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(updateMember).toHaveBeenCalledWith('t', 'man', { status });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before revoking an invitation', async () => {
    revokeInvitation.mockResolvedValue(undefined);
    show({ invitations: [invitation('sara', '2099-01-01T00:00:00Z')] });
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(revokeInvitation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke invitation' }));
    await waitFor(() => expect(revokeInvitation).toHaveBeenCalledWith('t', 'sara'));
  });

  it('explains a refusal in Arabic', async () => {
    updateMember.mockRejectedValue(
      apiError({
        code: 'UNPROCESSABLE_ENTITY',
        message: 'Everyone assigned here must be an active member of this organization.',
        reason: 'common.inactiveMember',
      }),
    );
    show({ locale: 'ar' });
    fireEvent.click(row('Majed').getByRole('button', { name: 'تعليق' }));
    fireEvent.click(screen.getByRole('button', { name: 'تعليق العضو' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      ARABIC_API_ERRORS['common.inactiveMember']!,
    );
  });
});

describe('invitations', () => {
  const invite = (email: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Invite member' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
  };

  it('tells expired invitations from open ones', () => {
    show({
      invitations: [
        invitation('old', '2020-01-01T00:00:00Z'),
        invitation('new', '2099-01-01T00:00:00Z'),
      ],
    });
    expect(row('old@example.test').getByText('Expired')).toBeInTheDocument();
    expect(row('new@example.test').getByText('Waiting for a reply')).toBeInTheDocument();
  });

  it('shows the link to share when no email was sent, and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), { clipboard: { writeText } }),
    );
    const acceptUrl = 'https://reven.example/accept-invite?token=t';
    createInvitation.mockResolvedValue({ invited: true, acceptUrl });
    show();
    invite('sara@example.test');
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Share this invitation link' }),
    );
    expect(dialog.getByLabelText('Invitation link')).toHaveValue(acceptUrl);
    expect(dialog.getByText(/privately/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Copy link' }));
    expect(await dialog.findByText('Link copied.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(acceptUrl);
    expect(refresh).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('says when the person was a member before and is back at once', async () => {
    createInvitation.mockResolvedValue({ invited: true, restored: true });
    show();
    invite('sara@example.test');
    expect(await screen.findByRole('dialog', { name: 'Member restored' })).toHaveTextContent(
      /sara@example\.test.*Manager/,
    );
  });

  it('just closes when the email was sent', async () => {
    createInvitation.mockResolvedValue({ invited: true });
    show();
    invite('sara@example.test');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('points at the email field when the address is not valid', async () => {
    createInvitation.mockRejectedValue(
      apiError({
        code: 'VALIDATION_FAILED',
        message: 'email must be an email',
        field_errors: [{ field: 'email', code: 'isEmail' }],
      }),
    );
    show();
    invite('sara@');
    await waitFor(() => expect(screen.getByLabelText('Email')).toBeInvalid());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address');
  });
});
