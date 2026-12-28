import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import { ApiError, type ApiErrorBody } from '@/src/lib/api/error';
import { ARABIC_API_ERRORS } from '@/src/lib/api/translate-error';
import { SignInForm } from '@/app/[locale]/(auth)/sign-in/SignInForm';
import { SignUpForm } from '@/app/[locale]/(auth)/sign-up/SignUpForm';
import { ForgotPasswordForm } from '@/app/[locale]/(auth)/forgot-password/ForgotPasswordForm';
import { ResetPasswordForm } from '@/app/[locale]/(auth)/reset-password/ResetPasswordForm';
import { AcceptInviteForm } from '@/app/[locale]/(auth)/accept-invite/AcceptInviteForm';
import { CreateOrganizationForm } from '@/app/[locale]/(onboarding)/create-organization/CreateOrganizationForm';
import { SignedInNotice } from '@/src/components/SignedInNotice';
import { LocalizedUi } from '@/src/components/LocalizedUi';

const api = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
  acceptInvite: vi.fn(),
}));
const createTenant = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));

vi.mock('@/src/lib/auth/client', () => api);
vi.mock('@/src/lib/tenant/client', () => ({ createTenant }));
vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => router,
}));

const show = (ui: ReactNode, locale: 'en' | 'ar' = 'en') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en}>
      <LocalizedUi>{ui}</LocalizedUi>
    </NextIntlClientProvider>,
  );
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = () => fireEvent.submit(document.querySelector('form')!);
const refusal = (body: Partial<ApiErrorBody>) =>
  new ApiError({ code: 'X', message: 'English.', correlation_id: 'c', retryable: false, ...body });
const tooMany = refusal({
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many attempts. Try again in 7 min.',
  reason: 'identity.tooManyAttempts',
  params: { minutes: 7 },
});
const preview = { email: 'new@example.test', tenantName: 'Alpha Holding', role: 'MANAGER' };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('account form errors', () => {
  it('names each wrong field, focuses the first, and sends nothing', () => {
    show(<SignUpForm />);
    type('Email', 'not-an-email');
    type('Password', 'short');
    send();
    expect(screen.getByLabelText('Full name')).toHaveFocus();
    expect(screen.getByLabelText('Full name')).toHaveAccessibleDescription(
      en.auth.fieldErrors.name,
    );
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(en.auth.fieldErrors.email);
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
      en.auth.fieldErrors.newPassword,
    );
    expect(api.signUp).not.toHaveBeenCalled();
  });

  it('puts what the API refuses on the field it refused', async () => {
    api.resetPassword.mockRejectedValue(
      refusal({
        code: 'VALIDATION_FAILED',
        field_errors: [{ field: 'newPassword', code: 'maxLength' }],
      }),
    );
    show(<ResetPasswordForm token="t" />);
    type('New password', 'long enough password');
    send();
    await waitFor(() =>
      expect(screen.getByLabelText('New password')).toHaveAccessibleDescription(
        en.auth.fieldErrors.newPassword,
      ),
    );
  });

  it('puts a taken email on the email field, in Arabic too', async () => {
    api.signUp.mockRejectedValue(
      refusal({ code: 'CONFLICT', message: 'An account with this email already exists.' }),
    );
    show(<SignUpForm />, 'ar');
    type(ar.auth.signUp.nameLabel, 'سلمى');
    type(ar.auth.signUp.emailLabel, ' salma@example.test ');
    type(ar.auth.signUp.passwordLabel, 'long enough password');
    send();
    const email = screen.getByLabelText(ar.auth.signUp.emailLabel);
    await waitFor(() => expect(email).toHaveAccessibleDescription(ar.auth.signUp.emailTaken));
    expect(email).toHaveFocus();
    expect(api.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'salma@example.test' }),
    );
  });

  it.each([
    ['sign-in', <SignInForm key="f" />, api.signIn],
    ['sign-up', <SignUpForm key="f" />, api.signUp],
    ['forgot-password', <ForgotPasswordForm key="f" />, api.requestPasswordReset],
    ['reset-password', <ResetPasswordForm key="f" token="t" />, api.resetPassword],
    ['accept-invite', <AcceptInviteForm key="f" token="t" preview={preview} />, api.acceptInvite],
    ['create-organization', <CreateOrganizationForm key="f" />, createTenant],
  ])('says how long to wait after too many attempts: %s', async (_, form, call) => {
    call.mockRejectedValue(tooMany);
    show(form);
    for (const input of document.querySelectorAll('input:not(:disabled)')) {
      const value = input.getAttribute('type') === 'email' ? 'a@example.test' : 'long enough text';
      fireEvent.change(input, { target: { value } });
    }
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts. Try again in 7 min.',
    );
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^(?!Show)/ })).not.toBeDisabled();
  });

  it('says the wait in Arabic from the Arabic catalogue', async () => {
    const before = ARABIC_API_ERRORS['identity.tooManyAttempts'];
    ARABIC_API_ERRORS['identity.tooManyAttempts'] = 'محاولات كثيرة. دقائق الانتظار: {minutes}.';
    api.signIn.mockRejectedValue(tooMany);
    show(<SignInForm />, 'ar');
    type(ar.auth.signIn.emailLabel, 'a@example.test');
    type(ar.auth.signIn.passwordLabel, 'x');
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent('دقائق الانتظار: 7.');
    if (before) ARABIC_API_ERRORS['identity.tooManyAttempts'] = before;
    else delete ARABIC_API_ERRORS['identity.tooManyAttempts'];
  });

  it('does not blame the password when the server cannot be reached', async () => {
    api.signIn.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    show(<SignInForm />);
    type('Email', 'a@example.test');
    type('Password', 'x');
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(en.auth.signIn.requestFailed);
    api.signIn.mockRejectedValueOnce(refusal({ code: 'UNAUTHENTICATED' }));
    send();
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(en.auth.signIn.genericError),
    );
  });

  it('claims a reset email was sent only when the API took the request', async () => {
    api.requestPasswordReset.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    show(<ForgotPasswordForm />);
    type('Email', 'a@example.test');
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      en.auth.forgotPassword.requestFailed,
    );
    api.requestPasswordReset.mockResolvedValueOnce(undefined);
    send();
    expect(await screen.findByText(en.auth.forgotPassword.successTitle)).toBeInTheDocument();
  });

  it('offers the next step for a used reset link and for an existing account', async () => {
    api.resetPassword.mockRejectedValue(refusal({ code: 'UNAUTHENTICATED' }));
    show(<ResetPasswordForm token="t" />);
    type('New password', 'long enough password');
    send();
    expect(
      await screen.findByRole('link', { name: en.auth.resetPassword.requestNewLink }),
    ).toHaveAttribute('href', '/forgot-password');
    cleanup();

    api.acceptInvite.mockRejectedValue(refusal({ code: 'CONFLICT' }));
    show(<AcceptInviteForm token="t" preview={preview} />);
    type('Full name', 'Salma');
    type('Password', 'long enough password');
    send();
    expect(
      await screen.findByRole('link', { name: en.auth.acceptInvite.goToSignIn }),
    ).toHaveAttribute('href', '/sign-in');
  });
});

describe('opening a link while signed in', () => {
  it('says who is signed in and, once signed out, shows the same address again', async () => {
    api.signOut.mockResolvedValue(undefined);
    show(<SignedInNotice email="owner@example.test" kind="reset" />, 'ar');
    expect(screen.getByText('owner@example.test').tagName).toBe('BDI');
    expect(screen.getByRole('link', { name: ar.auth.signedIn.stay })).toHaveAttribute(
      'href',
      '/workspace',
    );
    fireEvent.click(screen.getByRole('button', { name: ar.auth.signedIn.signOut }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('says so when signing out fails', async () => {
    api.signOut.mockRejectedValue(new TypeError('Failed to fetch'));
    show(<SignedInNotice email="owner@example.test" kind="invite" />);
    fireEvent.click(screen.getByRole('button', { name: en.auth.signedIn.signOut }));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.auth.signedIn.signOutError);
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
