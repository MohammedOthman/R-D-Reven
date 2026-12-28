'use client';

import { useWorkspaceDate, useWorkspaceDay } from '@/src/components/WorkspaceFormat';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, Plus, Upload, Download, ExternalLink } from 'lucide-react';
import {
  PageHeader,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  StatusBadge,
  FormField,
  Input,
  Textarea,
  DateInput,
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
  EmptyState,
} from '@revn/ui';
import { useRouter } from '@/src/i18n/navigation';
import { updateOutcome } from '@/src/lib/outcomes/client';
import { outcomeContributors, outcomeVerifiers } from '@/src/lib/outcomes/verifiers';
import { roleLabelKey } from '@/src/lib/tenant/roleLabels';
import { createContribution } from '@/src/lib/contributions/client';
import {
  createEvidence,
  replaceEvidence,
  uploadEvidenceFile,
  downloadEvidenceFile,
} from '@/src/lib/evidence/client';
import { ConfirmDialog } from '@/src/components/ConfirmDialog';
import { Fact, FactGrid } from '@/src/components/Fact';
import { DialogOpener } from '@/src/components/DialogOpener';
import { FormError } from '@/src/components/FormError';
import { Parts } from '@/src/components/Parts';
import { PersonSelect } from '@/src/components/PersonSelect';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { formatAmount } from '@/src/lib/format/amount';
import { useRefresh } from '@/src/lib/use-refresh';
import type { MembershipRole } from '@/src/lib/tenant/types';
import type { MemberSummary } from '@/src/lib/members/types';
import type { EvidenceClassification } from '@/src/lib/contributions/types';
import type { Evidence } from '@/src/lib/evidence/types';
import {
  VALID_OUTCOME_TRANSITIONS,
  isProofOpen,
  type Outcome,
  type OutcomeStatus,
} from '@/src/lib/outcomes/types';

const SUBMIT_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'MANAGER'];
const VERIFY_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'REVIEWER'];
const NONE = '__none__';

const STATUS_TONE: Record<OutcomeStatus, 'neutral' | 'accent' | 'positive' | 'caution' | 'alert'> =
  {
    DRAFT: 'neutral',
    SUBMITTED: 'accent',
    VERIFICATION_REQUIRED: 'caution',
    VERIFIED: 'positive',
    REJECTED: 'alert',
    SUPERSEDED: 'neutral',
  };

// Mirrors ALLOWED_EVIDENCE_MIME_TYPES in the API, which is what enforces it.
const EVIDENCE_FILE_TYPES = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv,.txt';

// Why nothing can be added to the proof, by status. Absent while it still can.
const LOCK_NOTE: Partial<Record<OutcomeStatus, string>> = {
  SUBMITTED: 'proofLockedInReview',
  VERIFIED: 'proofLockedVerified',
  REJECTED: 'proofLockedClosed',
  SUPERSEDED: 'proofLockedClosed',
};

export function OutcomeWorkspace({
  tenantId,
  initialOutcome,
  partnerName,
  members,
  currentRole,
  currentUserId,
}: {
  tenantId: string;
  initialOutcome: Outcome;
  partnerName: string | null;
  members: MemberSummary[];
  currentRole: MembershipRole;
  currentUserId: string;
}) {
  const formatDate = useWorkspaceDate();
  const formatDay = useWorkspaceDay();
  const locale = useLocale();
  const t = useTranslations('evidenceOutcomes');
  const router = useRouter();
  const [refreshing, refresh] = useRefresh();
  const canSubmit = SUBMIT_ROLES.includes(currentRole);
  // Server-enforced; mirrored here only to decide which buttons to show.
  const mayVerify =
    VERIFY_ROLES.includes(currentRole) &&
    (currentRole !== 'REVIEWER' || initialOutcome.verifierId === currentUserId);
  const involved = outcomeContributors(initialOutcome).has(currentUserId);
  const canVerify = mayVerify && !involved;

  const outcome = initialOutcome;
  const [submitOpen, setSubmitOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [requestMoreOpen, setRequestMoreOpen] = useState(false);
  const [contributionOpen, setContributionOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);

  const memberName = (userId: string | null) => members.find((m) => m.id === userId)?.name ?? '—';

  const nextStatuses = VALID_OUTCOME_TRANSITIONS[outcome.status];
  const canAddProof = canSubmit && isProofOpen(outcome.status);
  const evidence = outcome.evidence ?? [];
  const replacementFor = (id: string) => evidence.find((e) => e.replacesEvidenceId === id);
  const replacing = evidence.find((e) => e.id === replacingId);
  const lockNote = LOCK_NOTE[outcome.status];
  // Records verified before the app stored who did it cannot say, so they must
  // not present the person who was asked as the one who verified.
  const verifiedById = outcome.status === 'VERIFIED' ? outcome.verifiedById : null;

  const handleRefusal = async (
    status: 'REJECTED' | 'VERIFICATION_REQUIRED',
    reason: string | undefined,
  ) => {
    await updateOutcome(tenantId, outcome.id, {
      version: outcome.version,
      status,
      rejectionReason: status === 'REJECTED' ? reason : undefined,
      verifierDisposition: status === 'VERIFICATION_REQUIRED' ? reason : undefined,
    });
    refresh();
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={partnerName ? `${t('eyebrow')} — ${partnerName}` : t('eyebrow')}
        title={outcome.type}
        description={t('workspaceDescription')}
        actions={
          <Button
            variant="ghost"
            onClick={() => router.push('/evidence-outcomes')}
            className="gap-1.5"
          >
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t('backButton')}
          </Button>
        }
      />

      <Card>
        <CardContent className="flex flex-col gap-4 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge label={t(`status.${outcome.status}`)} tone={STATUS_TONE[outcome.status]} />
          </div>

          <FactGrid>
            <Fact label={t('claimedResultHeader')}>{outcome.claimedResult}</Fact>
            <Fact label={t('valueHeader')}>
              {outcome.value === null
                ? '—'
                : `${formatAmount(outcome.value, locale)} ${outcome.unit ?? ''}`}
            </Fact>
            <Fact label={t('periodLabel')}>{outcome.period ?? '—'}</Fact>
            {verifiedById && (
              <Fact label={t('verifiedByLabel')}>
                <Parts
                  items={[
                    memberName(verifiedById),
                    outcome.verifiedAt && formatDate(outcome.verifiedAt),
                  ]}
                />
              </Fact>
            )}
            {(!verifiedById || verifiedById !== outcome.verifierId) && (
              <Fact label={t('askedToVerifyLabel')}>{memberName(outcome.verifierId)}</Fact>
            )}
          </FactGrid>

          {outcome.rejectionReason && (
            <p className="text-status-alert text-sm">
              {t('rejectionReasonPrefix')} <bdi>{outcome.rejectionReason}</bdi>
            </p>
          )}
          {outcome.verifierDisposition && outcome.status === 'VERIFICATION_REQUIRED' && (
            <p className="text-status-caution text-sm">
              {t('verifierDispositionPrefix')} <bdi>{outcome.verifierDisposition}</bdi>
            </p>
          )}

          {outcome.verifierDisposition && outcome.status === 'VERIFIED' && (
            <p className="text-muted-body text-sm">
              {t('verifierNotePrefix')} <bdi>{outcome.verifierDisposition}</bdi>
            </p>
          )}
          {outcome.status === 'SUBMITTED' && mayVerify && involved && (
            <p className="text-muted-body text-sm">{t('independenceNote')}</p>
          )}

          {nextStatuses.length > 0 && (canSubmit || canVerify) && (
            <div className="flex flex-col gap-2 border-t border-[var(--border-default)] pt-4">
              <p className="text-muted-body text-xs font-medium tracking-[var(--tracking-label)] uppercase">
                {t('availableActionsLabel')}
              </p>
              <div className="flex flex-wrap gap-2">
                {outcome.status === 'SUBMITTED' && canSubmit && (
                  <DialogOpener
                    busy={refreshing}
                    variant="secondary"
                    size="sm"
                    onClick={() => setSubmitOpen(true)}
                  >
                    {t('changeVerifierButton')}
                  </DialogOpener>
                )}
                {nextStatuses.includes('SUBMITTED') && canSubmit && (
                  <DialogOpener
                    busy={refreshing}
                    variant="secondary"
                    size="sm"
                    onClick={() => setSubmitOpen(true)}
                  >
                    {t('submitButton')}
                  </DialogOpener>
                )}
                {nextStatuses.includes('VERIFIED') && canVerify && (
                  <DialogOpener
                    busy={refreshing}
                    variant="secondary"
                    size="sm"
                    onClick={() => setVerifyOpen(true)}
                  >
                    {t('verifyButton')}
                  </DialogOpener>
                )}
                {nextStatuses.includes('REJECTED') && canVerify && (
                  <DialogOpener
                    busy={refreshing}
                    variant="secondary"
                    size="sm"
                    onClick={() => setRejectOpen(true)}
                  >
                    {t('rejectButton')}
                  </DialogOpener>
                )}
                {nextStatuses.includes('VERIFICATION_REQUIRED') && canVerify && (
                  <DialogOpener
                    busy={refreshing}
                    variant="secondary"
                    size="sm"
                    onClick={() => setRequestMoreOpen(true)}
                  >
                    {t('requestMoreEvidenceButton')}
                  </DialogOpener>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {lockNote && <p className="text-muted-body text-sm">{t(lockNote)}</p>}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t('contributionsTitle')}</CardTitle>
            <CardDescription>{t('contributionsDescription')}</CardDescription>
          </div>
          {canAddProof && (
            <DialogOpener
              busy={refreshing}
              size="sm"
              variant="secondary"
              onClick={() => setContributionOpen(true)}
              className="gap-1.5"
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('addContributionButton')}
            </DialogOpener>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {!outcome.contributions || outcome.contributions.length === 0 ? (
            <EmptyState title={t('noContributionsTitle')} />
          ) : (
            outcome.contributions.map((c) => (
              <div
                key={c.id}
                className="rounded-md border border-[var(--border-default)] px-3 py-2"
              >
                <p className="text-ink text-sm font-medium break-words whitespace-pre-wrap">
                  <bdi>{c.narrative}</bdi>
                </p>
                <p className="text-muted-body text-xs break-words">
                  <Parts
                    items={[
                      c.type,
                      memberName(c.actorId),
                      formatDay(c.observedAt),
                      t(`classification.${c.classification}`),
                    ]}
                  />
                </p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t('evidenceTitle')}</CardTitle>
            <CardDescription>{t('evidenceDescription')}</CardDescription>
          </div>
          {canAddProof && (
            <DialogOpener
              busy={refreshing}
              size="sm"
              variant="secondary"
              onClick={() => setEvidenceOpen(true)}
              className="gap-1.5"
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('addEvidenceButton')}
            </DialogOpener>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {evidence.length === 0 ? (
            <EmptyState title={t('noEvidenceTitle')} />
          ) : (
            evidence.map((e) => (
              <EvidenceRow
                key={e.id}
                tenantId={tenantId}
                evidence={e}
                replacement={replacementFor(e.id)}
                canWrite={canAddProof}
                refreshing={refreshing}
                onReplace={() => setReplacingId(e.id)}
                onSaved={refresh}
              />
            ))
          )}
        </CardContent>
      </Card>

      {canSubmit && submitOpen && (
        <SubmitDialog
          open={submitOpen}
          onOpenChange={setSubmitOpen}
          tenantId={tenantId}
          outcome={outcome}
          members={members}
          currentUserId={currentUserId}
          onSaved={refresh}
        />
      )}
      {canVerify && verifyOpen && (
        <VerifyDialog
          open={verifyOpen}
          onOpenChange={setVerifyOpen}
          tenantId={tenantId}
          outcome={outcome}
          onSaved={refresh}
        />
      )}
      {canVerify && rejectOpen && (
        <ConfirmDialog
          title={t('rejectDialogTitle')}
          description={t('rejectDialogDescription')}
          confirmLabel={t('rejectButton')}
          reason={{ label: t('reasonLabel'), required: true }}
          onConfirm={(reason) => handleRefusal('REJECTED', reason)}
          onClose={() => setRejectOpen(false)}
        />
      )}
      {canVerify && requestMoreOpen && (
        <ConfirmDialog
          title={t('requestMoreEvidenceDialogTitle')}
          description={t('requestMoreEvidenceDialogDescription')}
          confirmLabel={t('requestMoreEvidenceButton')}
          destructive={false}
          reason={{ label: t('reasonLabel'), required: true }}
          onConfirm={(reason) => handleRefusal('VERIFICATION_REQUIRED', reason)}
          onClose={() => setRequestMoreOpen(false)}
        />
      )}
      {canAddProof && contributionOpen && (
        <AddContributionDialog
          open={contributionOpen}
          onOpenChange={setContributionOpen}
          tenantId={tenantId}
          outcomeId={outcome.id}
          members={members}
          onSaved={refresh}
        />
      )}
      {canAddProof && evidenceOpen && (
        <AddEvidenceDialog
          open={evidenceOpen}
          onOpenChange={setEvidenceOpen}
          tenantId={tenantId}
          outcomeId={outcome.id}
          onSaved={refresh}
        />
      )}
      {canAddProof && replacing && (
        <AddEvidenceDialog
          open
          onOpenChange={(open) => !open && setReplacingId(null)}
          tenantId={tenantId}
          outcomeId={outcome.id}
          replaces={replacing}
          onSaved={refresh}
        />
      )}
    </div>
  );
}

function SubmitDialog({
  open,
  onOpenChange,
  tenantId,
  outcome,
  members,
  currentUserId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  outcome: Outcome;
  members: MemberSummary[];
  currentUserId: string;
  onSaved: () => void;
}) {
  const t = useTranslations('evidenceOutcomes');
  const apiErrorMessage = useApiErrorMessage();
  const tRole = useTranslations();
  const [verifierId, setVerifierId] = useState(outcome.verifierId ?? NONE);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reassigning = outcome.status === 'SUBMITTED';
  const verifiers = outcomeVerifiers(members, outcome, reassigning ? undefined : currentUserId);
  const validVerifier = verifiers.some((member) => member.id === verifierId);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!validVerifier) return;
    setSubmitting(true);
    setError(null);
    try {
      await updateOutcome(tenantId, outcome.id, {
        version: outcome.version,
        ...(reassigning ? {} : { status: 'SUBMITTED' as const }),
        verifierId,
      });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('cancel')}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>
              {t(reassigning ? 'changeVerifierButton' : 'submitDialogTitle')}
            </DialogTitle>
            <DialogDescription>
              {t(reassigning ? 'changeVerifierDescription' : 'submitDialogDescription')}
            </DialogDescription>
          </DialogHeader>

          <FormError message={error} />

          <FormField id="outcome-verifier" label={t('verifierLabel')}>
            <Select value={validVerifier ? verifierId : NONE} onValueChange={setVerifierId}>
              <SelectTrigger id="outcome-verifier">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('selectVerifierPlaceholder')}</SelectItem>
                {verifiers.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name} · {tRole(roleLabelKey(m.role))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          {verifiers.length === 0 && (
            <p role="status" className="text-muted-body text-sm">
              {t('noEligibleVerifier')}
            </p>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={!validVerifier || (reassigning && verifierId === outcome.verifierId)}
              loading={submitting}
            >
              {t(reassigning ? 'changeVerifierButton' : 'submitButton')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VerifyDialog({
  open,
  onOpenChange,
  tenantId,
  outcome,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  outcome: Outcome;
  onSaved: () => void;
}) {
  const t = useTranslations('evidenceOutcomes');
  const apiErrorMessage = useApiErrorMessage();
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasEvidence = (outcome.evidence?.length ?? 0) > 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await updateOutcome(tenantId, outcome.id, {
        version: outcome.version,
        status: 'VERIFIED',
        verifierDisposition: note || undefined,
      });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('cancel')}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('verifyDialogTitle')}</DialogTitle>
            <DialogDescription>{t('verifyDialogDescription')}</DialogDescription>
          </DialogHeader>

          <FormError message={error} />
          {!hasEvidence && <p className="text-status-alert text-sm">{t('noEvidenceWarning')}</p>}

          <FormField id="outcome-verify-note" label={t('verifierDispositionLabel')}>
            <Textarea
              id="outcome-verify-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </FormField>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!hasEvidence} loading={submitting}>
              {t('verifyButton')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddContributionDialog({
  open,
  onOpenChange,
  tenantId,
  outcomeId,
  members,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  outcomeId: string;
  members: MemberSummary[];
  onSaved: () => void;
}) {
  const t = useTranslations('evidenceOutcomes');
  const apiErrorMessage = useApiErrorMessage();
  const [type, setType] = useState('');
  const [actorId, setActorId] = useState<string | null>(null);
  const [observedAt, setObservedAt] = useState('');
  const [narrative, setNarrative] = useState('');
  const [classification, setClassification] = useState<EvidenceClassification>('INTERNAL');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!type || !observedAt || !narrative) return;
    setSubmitting(true);
    setError(null);
    try {
      await createContribution(tenantId, {
        outcomeId,
        type,
        actorId: actorId ?? undefined,
        observedAt: new Date(observedAt).toISOString(),
        narrative,
        classification,
      });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('cancel')}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('addContributionButton')}</DialogTitle>
            <DialogDescription>{t('addContributionDescription')}</DialogDescription>
          </DialogHeader>

          <FormError message={error} />

          <FormField id="contribution-type" label={t('contributionTypeLabel')}>
            <Input
              id="contribution-type"
              required
              value={type}
              onChange={(e) => setType(e.target.value)}
            />
          </FormField>

          <FormField id="contribution-narrative" label={t('narrativeLabel')}>
            <Textarea
              id="contribution-narrative"
              required
              value={narrative}
              onChange={(e) => setNarrative(e.target.value)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="contribution-actor" label={t('actorLabel')} hint={t('actorHint')}>
              <PersonSelect
                id="contribution-actor"
                members={members}
                value={actorId}
                onChange={setActorId}
                emptyLabel={t('actorDefaultOption')}
              />
            </FormField>
            <FormField id="contribution-observed" label={t('observedAtLabel')}>
              <DateInput
                id="contribution-observed"
                required
                value={observedAt}
                onChange={(e) => setObservedAt(e.target.value)}
              />
            </FormField>
          </div>

          <FormField id="contribution-classification" label={t('classificationLabel')}>
            <Select
              value={classification}
              onValueChange={(value) => setClassification(value as EvidenceClassification)}
            >
              <SelectTrigger id="contribution-classification">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="INTERNAL">{t('classificationInternal')}</SelectItem>
                <SelectItem value="SHAREABLE">{t('classificationShareable')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={!type || !observedAt || !narrative}
              loading={submitting}
            >
              {t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddEvidenceDialog({
  open,
  onOpenChange,
  tenantId,
  outcomeId,
  replaces,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  outcomeId: string;
  /** Set to add a newer version of this evidence. The old one stays on the record. */
  replaces?: Evidence;
  onSaved: () => void;
}) {
  const t = useTranslations('evidenceOutcomes');
  const apiErrorMessage = useApiErrorMessage();
  const [source, setSource] = useState('');
  const [observedAt, setObservedAt] = useState('');
  const [classification, setClassification] = useState<EvidenceClassification>(
    replaces?.classification ?? 'INTERNAL',
  );
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The record and its file are two requests. Once the record exists, trying
  // again must only send the file, or every retry adds another record.
  const [savedId, setSavedId] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!source || !observedAt) return;
    setSubmitting(true);
    setError(null);
    let evidenceId = savedId;
    try {
      if (!evidenceId) {
        const input = {
          source,
          observedAt: new Date(observedAt).toISOString(),
          classification,
        };
        const { evidence } = replaces
          ? await replaceEvidence(tenantId, replaces.id, input)
          : await createEvidence(tenantId, { outcomeId, ...input });
        evidenceId = evidence.id;
        setSavedId(evidenceId);
        onSaved();
      }
      if (file) {
        await uploadEvidenceFile(tenantId, evidenceId, file);
        onSaved();
      }
      onOpenChange(false);
    } catch (err) {
      if (!evidenceId) {
        setError(apiErrorMessage(err, t('genericError')));
      } else {
        const reason = apiErrorMessage(err, '');
        setError(reason ? `${t('evidenceSavedWithoutFile')} ${reason}` : t('fileUploadError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('cancel')}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t(replaces ? 'replaceEvidenceTitle' : 'addEvidenceButton')}</DialogTitle>
            <DialogDescription>
              {replaces
                ? t('replaceEvidenceDescription', { source: replaces.source })
                : t('addEvidenceDescription')}
            </DialogDescription>
          </DialogHeader>

          <FormError message={error} />

          <FormField id="evidence-source" label={t('sourceLabel')} hint={t('sourceHint')}>
            <Input
              id="evidence-source"
              required
              disabled={!!savedId}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          </FormField>

          <FormField id="evidence-file" label={t('fileLabel')} hint={t('fileHint')}>
            <Input
              id="evidence-file"
              type="file"
              accept={EVIDENCE_FILE_TYPES}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="evidence-observed" label={t('observedAtLabel')}>
              <DateInput
                id="evidence-observed"
                required
                disabled={!!savedId}
                value={observedAt}
                onChange={(e) => setObservedAt(e.target.value)}
              />
            </FormField>
            <FormField id="evidence-classification" label={t('classificationLabel')}>
              <Select
                disabled={!!savedId}
                value={classification}
                onValueChange={(value) => setClassification(value as EvidenceClassification)}
              >
                <SelectTrigger id="evidence-classification">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="INTERNAL">{t('classificationInternal')}</SelectItem>
                  <SelectItem value="SHAREABLE">{t('classificationShareable')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!source || !observedAt} loading={submitting}>
              {t(replaces ? 'replaceButton' : 'create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EvidenceRow({
  tenantId,
  evidence,
  replacement,
  canWrite,
  refreshing,
  onReplace,
  onSaved,
}: {
  tenantId: string;
  evidence: Evidence;
  /** The newer evidence that took this one's place, if any did. */
  replacement: Evidence | undefined;
  canWrite: boolean;
  refreshing: boolean;
  onReplace: () => void;
  onSaved: () => void;
}) {
  const formatDay = useWorkspaceDay();
  const t = useTranslations('evidenceOutcomes');
  const apiErrorMessage = useApiErrorMessage();
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sourceUrl = /^https?:\/\//i.test(evidence.source) ? evidence.source : null;
  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const blob = await downloadEvidenceFile(tenantId, evidence.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = evidence.fileName ?? 'evidence';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(apiErrorMessage(err, t('downloadError')));
    } finally {
      setDownloading(false);
    }
  };

  const handleFileSelect = async (fileList: FileList | null) => {
    const selected = fileList?.[0];
    if (!selected) return;
    setUploading(true);
    setError(null);
    try {
      await uploadEvidenceFile(tenantId, evidence.id, selected);
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-md border border-[var(--border-default)] px-3 py-2">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-ink text-sm font-medium break-words">
            <bdi>{evidence.source}</bdi>
          </p>
          <p className="text-muted-body text-xs break-words">
            <Parts
              items={[
                t(`classification.${evidence.classification}`),
                formatDay(evidence.observedAt),
                evidence.fileName,
              ]}
            />
          </p>
          {replacement && (
            <p className="text-muted-body text-xs break-words">
              {t('replacedBy', { source: replacement.source })}
            </p>
          )}
          <FormError message={error} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {replacement && <StatusBadge label={t('replacedBadge')} />}
          {evidence.storageKey && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={downloading}
              leadingIcon={<Download className="size-4" aria-hidden="true" />}
              onClick={handleDownload}
            >
              {t('downloadFileButton')}
            </Button>
          )}
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent-deep inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium underline-offset-4 hover:underline"
            >
              <ExternalLink className="size-4" aria-hidden="true" />
              {t('openSourceButton')}
            </a>
          )}
          {canWrite && !replacement && (
            <DialogOpener busy={refreshing} variant="ghost" size="sm" onClick={onReplace}>
              {t('replaceButton')}
            </DialogOpener>
          )}
          {canWrite && !replacement && !evidence.storageKey && (
            <label className="text-muted-body focus-within:ring-accent relative flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-3 text-sm focus-within:ring-2 hover:underline">
              <Upload className="size-3.5" aria-hidden="true" />
              {uploading ? t('uploading') : t('uploadFileButton')}
              <input
                type="file"
                accept={EVIDENCE_FILE_TYPES}
                className="absolute inset-0 w-full cursor-pointer opacity-0"
                aria-label={t('uploadFileButton')}
                disabled={uploading || refreshing}
                onChange={(e) => handleFileSelect(e.target.files)}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
