'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Textarea,
  useToast,
} from '@revn/ui';
import { FormError } from '@/src/components/FormError';
import { ApiError } from '@/src/lib/api/error';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { createAccount, updateAccount } from '@/src/lib/ecosystem/client';
import type { EcosystemAccount } from '@/src/lib/ecosystem/types';
import { parseNumber } from '@/src/lib/format/parse-number';
import { isolate } from './ecosystem-visuals';

const LARGEST_HEADCOUNT = 2_147_483_647;

const EMPTY = {
  name: '',
  domain: '',
  headcount: '',
  hqCity: '',
  hqCountry: '',
  parentName: '',
  technologies: '',
  keywords: '',
  industryCodes: '',
  lists: '',
};
type Form = typeof EMPTY;
type ListField = 'technologies' | 'keywords' | 'industryCodes' | 'lists';

function toForm(account: EcosystemAccount): Form {
  return {
    name: account.name,
    domain: account.domains[0] ?? '',
    headcount: account.headcount === null ? '' : String(account.headcount),
    hqCity: account.hqCity ?? '',
    hqCountry: account.hqCountry ?? '',
    parentName: account.parentName ?? '',
    technologies: account.technologies.join(', '),
    keywords: account.keywords.join(', '),
    industryCodes: account.industryCodes.join(', '),
    lists: account.lists.join(', '),
  };
}

function splitList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[\n,،]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

/** Undefined when it is not a team size. */
function readHeadcount(value: string): number | null | undefined {
  if (!value.trim()) return null;
  const count = parseNumber(value);
  return count !== null && Number.isInteger(count) && count >= 0 && count <= LARGEST_HEADCOUNT
    ? count
    : undefined;
}

/** Adds a company, or edits `account` when there is one. Render it only while it is open. */
export function CompanyDialog({
  tenantId,
  account,
  onClose,
  onSaved,
}: {
  tenantId: string;
  account?: EcosystemAccount;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const t = useTranslations('ecosystem');
  const common = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const { toast } = useToast();
  const [initial] = useState<Form>(() => (account ? toForm(account) : EMPTY));
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{
    form?: string;
    name?: string;
    domain?: string;
    headcount?: string;
  }>({});

  const field = (key: keyof Form) => ({
    id: `company-${key}`,
    value: form[key],
    onChange: (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [key]: event.target.value })),
  });

  const save = async (headcount: number | null) => {
    if (!account) {
      const { account: created } = await createAccount(tenantId, {
        name: form.name.trim(),
        domain: form.domain.trim() || undefined,
        headcount: headcount ?? undefined,
        hqCity: form.hqCity.trim() || undefined,
        hqCountry: form.hqCountry.trim() || undefined,
        parentName: form.parentName.trim() || undefined,
        technologies: splitList(form.technologies),
        keywords: splitList(form.keywords),
        industryCodes: splitList(form.industryCodes),
        lists: splitList(form.lists),
      });
      return created.id;
    }
    // Only what was changed here. A list with a comma inside one of its
    // entries would come back in pieces if it were always sent.
    const changed = (key: keyof Form) => form[key].trim() !== initial[key].trim();
    const text = (key: keyof Form) => (changed(key) ? form[key].trim() || null : undefined);
    const list = (key: ListField) => (changed(key) ? splitList(form[key]) : undefined);
    if ((Object.keys(form) as (keyof Form)[]).some(changed)) {
      await updateAccount(tenantId, account.id, {
        version: account.version,
        name: changed('name') ? form.name.trim() : undefined,
        domain: text('domain'),
        headcount: changed('headcount') ? headcount : undefined,
        hqCity: text('hqCity'),
        hqCountry: text('hqCountry'),
        parentName: text('parentName'),
        technologies: list('technologies'),
        keywords: list('keywords'),
        industryCodes: list('industryCodes'),
        lists: list('lists'),
      });
    }
    return account.id;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const headcount = readHeadcount(form.headcount);
    const found = {
      name: form.name.trim() ? undefined : t('nameError'),
      headcount: headcount === undefined ? t('headcountError') : undefined,
    };
    setErrors(found);
    if (found.name || headcount === undefined) return;

    setSaving(true);
    try {
      const id = await save(headcount);
      toast(
        account
          ? { title: t('edit.savedTitle'), description: t('edit.savedDescription') }
          : { title: t('addedTitle'), description: t('addedDescription') },
      );
      onClose();
      onSaved(id);
    } catch (error) {
      const message = apiErrorMessage(error, t('genericError'));
      setErrors(
        error instanceof ApiError && error.body.reason === 'ecosystem.domainTaken'
          ? { domain: message }
          : { form: message },
      );
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-2xl" closeLabel={common('close')}>
        <DialogHeader>
          <DialogTitle>
            {account ? t('edit.title', { name: isolate(account.name) }) : t('add.title')}
          </DialogTitle>
          <DialogDescription>
            {account ? t('edit.description') : t('add.description')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="company-name" label={t('add.nameLabel')} error={errors.name} required>
              <Input {...field('name')} maxLength={200} dir="auto" autoFocus />
            </FormField>
            <FormField
              id="company-domain"
              label={t('add.domainLabel')}
              hint={t('add.domainHint')}
              error={errors.domain}
            >
              <Input {...field('domain')} maxLength={200} placeholder="acme.com" dir="ltr" />
            </FormField>
            <FormField
              id="company-headcount"
              label={t('add.headcountLabel')}
              error={errors.headcount}
            >
              <Input {...field('headcount')} inputMode="numeric" />
            </FormField>
            <FormField id="company-parentName" label={t('add.parentLabel')}>
              <Input {...field('parentName')} maxLength={200} dir="auto" />
            </FormField>
            <FormField id="company-hqCity" label={t('add.hqCityLabel')}>
              <Input {...field('hqCity')} maxLength={120} dir="auto" />
            </FormField>
            <FormField id="company-hqCountry" label={t('add.hqCountryLabel')}>
              <Input {...field('hqCountry')} maxLength={120} dir="auto" />
            </FormField>
          </div>
          <FormField
            id="company-technologies"
            label={t('add.technologiesLabel')}
            hint={t('add.technologiesHint')}
          >
            <Textarea {...field('technologies')} rows={2} dir="auto" />
          </FormField>
          <FormField
            id="company-keywords"
            label={t('add.keywordsLabel')}
            hint={t('add.keywordsHint')}
          >
            <Textarea {...field('keywords')} rows={2} dir="auto" />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="company-industryCodes"
              label={t('add.industriesLabel')}
              hint={t('add.industriesHint')}
            >
              <Input {...field('industryCodes')} dir="auto" />
            </FormField>
            <FormField id="company-lists" label={t('add.listsLabel')} hint={t('add.listsHint')}>
              <Input {...field('lists')} dir="auto" />
            </FormField>
          </div>
          <FormError message={errors.form} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary" disabled={saving}>
                {t('add.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" loading={saving}>
              {account
                ? saving
                  ? t('edit.saving')
                  : t('edit.save')
                : saving
                  ? t('add.saving')
                  : t('add.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
