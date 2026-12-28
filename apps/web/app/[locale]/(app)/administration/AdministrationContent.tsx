'use client';

import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { UserPlus, UserMinus, Ban, Copy, RotateCcw, XCircle } from 'lucide-react';
import {
  PageHeader,
  DataTable,
  type DataTableColumn,
  StatusBadge,
  Avatar,
  Button,
  FormField,
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
  useToast,
} from '@revn/ui';
import { ConfirmDialog } from '@/src/components/ConfirmDialog';
import { DialogOpener } from '@/src/components/DialogOpener';
import { FormError } from '@/src/components/FormError';
import { useWorkspaceDate } from '@/src/components/WorkspaceFormat';
import { useRefresh } from '@/src/lib/use-refresh';
import { useTablePaging } from '@/src/lib/table-paging';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { updateMember, createInvitation, revokeInvitation } from '@/src/lib/members/client';
import { ApiError } from '@/src/lib/api/error';
import { roleLabelKey } from '@/src/lib/tenant/roleLabels';
import { MEMBERSHIP_ROLES, type MembershipRole } from '@/src/lib/tenant/types';
import type { Member, Invitation, InvitationResult } from '@/src/lib/members/types';

/** Only an owner can make someone an owner, or change an owner. The API enforces the same. */
const rolesGrantedBy = (role: MembershipRole) =>
  role === 'OWNER' ? MEMBERSHIP_ROLES : MEMBERSHIP_ROLES.filter((r) => r !== 'OWNER');

type Confirmation =
  { kind: 'suspend' | 'remove'; member: Member } | { kind: 'revoke'; invitation: Invitation };

export function AdministrationContent({
  tenantId,
  initialMembers,
  initialInvitations,
  currentRole,
}: {
  tenantId: string;
  initialMembers: Member[];
  initialInvitations: Invitation[];
  currentRole: MembershipRole;
}) {
  const t = useTranslations('administration');
  const tRole = useTranslations();
  const formatDate = useWorkspaceDate();
  const apiErrorMessage = useApiErrorMessage();
  const paging = useTablePaging();
  const [refreshing, refresh] = useRefresh();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  // The member whose role was changed or who was reactivated last.
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [openedAt] = useState(() => Date.now());

  const busy = saving || refreshing;
  const roleLabel = (role: MembershipRole) => tRole(roleLabelKey(role));
  const canManage = (member: Member) => currentRole === 'OWNER' || member.role !== 'OWNER';

  const changeMember = async (
    member: Member,
    change: { role?: MembershipRole; status?: 'ACTIVE' },
  ) => {
    setBusyId(member.id);
    setSaving(true);
    try {
      await updateMember(tenantId, member.id, change);
      refresh();
    } catch (err) {
      toast({
        title: t('memberUpdateErrorTitle'),
        description: apiErrorMessage(err, t('genericError')),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const confirmMemberStatus = async (member: Member, status: 'SUSPENDED' | 'REMOVED') => {
    await updateMember(tenantId, member.id, { status });
    refresh();
  };

  const confirmRevoke = async (invitation: Invitation) => {
    await revokeInvitation(tenantId, invitation.id);
    refresh();
  };

  const memberColumns: DataTableColumn<Member>[] = [
    {
      key: 'member',
      header: t('memberHeader'),
      render: (m) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={m.user.name} size="sm" />
          <div className="min-w-0">
            <p className="text-ink truncate text-sm font-medium">{m.user.name}</p>
            <p className="text-muted-body truncate text-xs">{m.user.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('roleHeader'),
      render: (m) =>
        canManage(m) ? (
          <Select
            value={m.role}
            onValueChange={(value) => {
              if (value !== m.role) void changeMember(m, { role: value as MembershipRole });
            }}
          >
            <SelectTrigger
              className="h-9 w-40"
              disabled={busy}
              aria-label={t('roleOf', { name: m.user.name })}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {rolesGrantedBy(currentRole).map((role) => (
                <SelectItem key={role} value={role}>
                  {roleLabel(role)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          roleLabel(m.role)
        ),
    },
    {
      key: 'status',
      header: t('statusHeader'),
      render: (m) =>
        m.status === 'ACTIVE' ? (
          <StatusBadge label={t('statusActive')} tone="positive" />
        ) : (
          <StatusBadge label={t('statusSuspended')} tone="caution" />
        ),
    },
    {
      key: 'actions',
      header: t('actionsHeader'),
      align: 'end',
      render: (m) =>
        canManage(m) ? (
          <div className="flex justify-end gap-1.5">
            {m.status === 'ACTIVE' ? (
              <DialogOpener
                variant="ghost"
                size="sm"
                busy={busy}
                onClick={() => setConfirmation({ kind: 'suspend', member: m })}
                className="gap-1.5"
              >
                <Ban className="size-4" aria-hidden="true" />
                {t('suspendAction')}
              </DialogOpener>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                loading={busy && busyId === m.id}
                disabled={busy}
                onClick={() => void changeMember(m, { status: 'ACTIVE' })}
                className="gap-1.5"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                {t('reactivateAction')}
              </Button>
            )}
            <DialogOpener
              variant="ghost"
              size="sm"
              busy={busy}
              onClick={() => setConfirmation({ kind: 'remove', member: m })}
              className="text-status-alert gap-1.5"
            >
              <UserMinus className="size-4" aria-hidden="true" />
              {t('removeAction')}
            </DialogOpener>
          </div>
        ) : null,
    },
  ];

  const invitationColumns: DataTableColumn<Invitation>[] = [
    { key: 'email', header: t('invitationEmailHeader') },
    { key: 'role', header: t('roleHeader'), render: (i) => roleLabel(i.role) },
    {
      key: 'status',
      header: t('statusHeader'),
      render: (i) => {
        const expired = new Date(i.expiresAt).getTime() <= openedAt;
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge
              label={expired ? t('invitationExpired') : t('invitationPending')}
              tone={expired ? 'caution' : 'neutral'}
            />
            <span className="text-muted-body text-xs">
              {expired
                ? t('invitationExpiredHint')
                : t('invitationExpiresOn', { date: formatDate(i.expiresAt) })}
            </span>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: t('actionsHeader'),
      align: 'end',
      render: (i) => (
        <DialogOpener
          variant="ghost"
          size="sm"
          busy={busy}
          onClick={() => setConfirmation({ kind: 'revoke', invitation: i })}
          className="text-status-alert gap-1.5"
        >
          <XCircle className="size-4" aria-hidden="true" />
          {t('revokeAction')}
        </DialogOpener>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        description={t('description')}
        actions={
          <Button onClick={() => setInviteOpen(true)} className="gap-1.5">
            <UserPlus className="size-4" aria-hidden="true" />
            {t('inviteButton')}
          </Button>
        }
      />

      <div className="flex flex-col gap-3">
        <h2 className="font-display text-ink text-base font-bold">{t('membersSectionTitle')}</h2>
        <DataTable
          columns={memberColumns}
          data={initialMembers}
          getRowId={(m) => m.id}
          {...paging}
        />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="font-display text-ink text-base font-bold">
          {t('invitationsSectionTitle')}
        </h2>
        <DataTable
          columns={invitationColumns}
          data={initialInvitations}
          getRowId={(i) => i.id}
          emptyTitle={t('invitationsEmptyTitle')}
          emptyDescription={t('invitationsEmptyDescription')}
          {...paging}
        />
      </div>

      {confirmation?.kind === 'suspend' && (
        <ConfirmDialog
          title={t('suspendConfirm.title', { name: confirmation.member.user.name })}
          description={t('suspendConfirm.description')}
          confirmLabel={t('suspendConfirm.confirm')}
          onConfirm={() => confirmMemberStatus(confirmation.member, 'SUSPENDED')}
          onClose={() => setConfirmation(null)}
        />
      )}
      {confirmation?.kind === 'remove' && (
        <ConfirmDialog
          title={t('removeConfirm.title', { name: confirmation.member.user.name })}
          description={t('removeConfirm.description')}
          confirmLabel={t('removeConfirm.confirm')}
          onConfirm={() => confirmMemberStatus(confirmation.member, 'REMOVED')}
          onClose={() => setConfirmation(null)}
        />
      )}
      {confirmation?.kind === 'revoke' && (
        <ConfirmDialog
          title={t('revokeConfirm.title')}
          description={t('revokeConfirm.description', { email: confirmation.invitation.email })}
          confirmLabel={t('revokeConfirm.confirm')}
          onConfirm={() => confirmRevoke(confirmation.invitation)}
          onClose={() => setConfirmation(null)}
        />
      )}

      {inviteOpen && (
        <InviteDialog
          onClose={() => setInviteOpen(false)}
          tenantId={tenantId}
          currentRole={currentRole}
          onInvited={refresh}
        />
      )}
    </div>
  );
}

function InviteDialog({
  onClose,
  tenantId,
  currentRole,
  onInvited,
}: {
  onClose: () => void;
  tenantId: string;
  currentRole: MembershipRole;
  onInvited: () => void;
}) {
  const t = useTranslations('administration');
  const tRole = useTranslations();
  const apiErrorMessage = useApiErrorMessage();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MembershipRole>('MANAGER');
  const [submitting, setSubmitting] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<InvitationResult | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setEmailError(null);
    setError(null);
    try {
      const sent = await createInvitation(tenantId, { email: email.trim(), role });
      onInvited();
      // Both of these need the reader to know something the list doesn't say.
      if (sent.acceptUrl || sent.restored) setResult(sent);
      else onClose();
    } catch (err) {
      if (err instanceof ApiError && err.fieldError('email')) {
        setEmailError(t('emailInvalidError'));
      } else {
        setError(apiErrorMessage(err, t('genericError')));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel={t(result ? 'done' : 'cancel')}>
        {result ? (
          <InvitationOutcome
            result={result}
            email={email.trim()}
            role={tRole(roleLabelKey(role))}
          />
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            <DialogHeader>
              <DialogTitle>{t('inviteDialogTitle')}</DialogTitle>
              <DialogDescription>{t('inviteDialogDescription')}</DialogDescription>
            </DialogHeader>

            <FormError message={error} />

            <FormField
              id="invite-form-email"
              label={t('emailLabel')}
              error={emailError ?? undefined}
            >
              <Input
                id="invite-form-email"
                type="email"
                required
                invalid={!!emailError}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </FormField>

            <FormField id="invite-form-role" label={t('roleHeader')}>
              <Select value={role} onValueChange={(value) => setRole(value as MembershipRole)}>
                <SelectTrigger id="invite-form-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {rolesGrantedBy(currentRole).map((r) => (
                    <SelectItem key={r} value={r}>
                      {tRole(roleLabelKey(r))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="ghost">
                  {t('cancel')}
                </Button>
              </DialogClose>
              <Button type="submit" loading={submitting}>
                {submitting ? t('inviting') : t('sendInvite')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function InvitationOutcome({
  result,
  email,
  role,
}: {
  result: InvitationResult;
  email: string;
  role: string;
}) {
  const t = useTranslations('administration');
  const link = useRef<HTMLInputElement>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.acceptUrl!);
      setCopyMessage(t('inviteLink.copied'));
    } catch {
      // Browsers refuse without a secure page or permission.
      link.current?.select();
      setCopyMessage(t('inviteLink.copyFailed'));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t(result.restored ? 'restored.title' : 'inviteLink.title')}</DialogTitle>
        <DialogDescription>
          {result.restored
            ? t('restored.description', { email, role })
            : t('inviteLink.description', { email })}
        </DialogDescription>
      </DialogHeader>

      {result.acceptUrl && (
        <>
          <FormField id="invite-link" label={t('inviteLink.label')}>
            <Input id="invite-link" ref={link} readOnly dir="ltr" value={result.acceptUrl} />
          </FormField>
          <div className="flex items-center gap-3">
            <Button type="button" variant="secondary" onClick={copy} className="gap-1.5">
              <Copy className="size-4" aria-hidden="true" />
              {t('inviteLink.copy')}
            </Button>
            <p role="status" className="text-muted-body text-sm">
              {copyMessage}
            </p>
          </div>
        </>
      )}

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button">{t('done')}</Button>
        </DialogClose>
      </DialogFooter>
    </div>
  );
}
