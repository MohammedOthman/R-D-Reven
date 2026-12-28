'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError } from '../api/error';
import { useApiErrorMessage } from '../api/use-api-error';

/** The same limits the API sets, so most mistakes are named without a round trip. */
const accepts = {
  name: (value: string) => value.trim().length > 0 && value.trim().length <= 200,
  organization: (value: string) => value.trim().length > 0 && value.trim().length <= 200,
  email: (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()),
  newPassword: (value: string) => value.length >= 12 && value.length <= 128,
  password: (value: string) => value.length > 0,
};
type Rule = keyof typeof accepts;

/** One input: its element id, the API's name for it, and the rule it must meet. */
interface Field {
  id: string;
  apiField: string;
  rule: Rule;
}

/**
 * Errors for the account forms. A problem with one field is shown on that
 * field, which also gets the focus; anything else goes to `formError`.
 */
export function useAccountForm<Name extends string>(fields: Record<Name, Field>) {
  const t = useTranslations('auth.fieldErrors');
  const apiError = useApiErrorMessage();
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Name, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const names = Object.keys(fields) as Name[];

  const showFieldErrors = (errors: Partial<Record<Name, string>>) => {
    setFieldErrors(errors);
    const first = names.find((name) => errors[name]);
    if (first) document.getElementById(fields[first].id)?.focus();
    return first !== undefined;
  };
  const errorsWhere = (isWrong: (name: Name) => boolean) =>
    Object.fromEntries(
      names.filter(isWrong).map((name) => [name, t(fields[name].rule)]),
    ) as Partial<Record<Name, string>>;

  return {
    submitting,
    fieldErrors,
    formError,
    /** Clears old errors and checks every field. True when the form can be sent. */
    begin(values: Record<Name, string>): boolean {
      setFormError(null);
      if (showFieldErrors(errorsWhere((name) => !accepts[fields[name].rule](values[name]))))
        return false;
      setSubmitting(true);
      return true;
    },
    /** `fallback` is said when the API gives no reason of its own. `field` puts the error there. */
    fail(error: unknown, fallback: string, field?: Name) {
      setSubmitting(false);
      if (field) {
        showFieldErrors({ [field]: apiError(error, fallback) } as Partial<Record<Name, string>>);
        return;
      }
      const refused = errorsWhere(
        (name) => error instanceof ApiError && !!error.fieldError(fields[name].apiField),
      );
      if (!showFieldErrors(refused)) setFormError(apiError(error, fallback));
    },
  };
}

export function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof ApiError && codes.includes(error.body.code);
}
