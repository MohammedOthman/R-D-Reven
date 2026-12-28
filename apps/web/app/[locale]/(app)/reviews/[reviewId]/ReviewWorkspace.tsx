'use client';

import {
  useWorkspaceDate,
  useWorkspaceDay,
  useWorkspaceTimezone,
} from '@/src/components/WorkspaceFormat';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, Plus } from 'lucide-react';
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
import { updateReview } from '@/src/lib/reviews/client';
import { createDecisionForReview, updateDecision } from '@/src/lib/decisions/client';
import { AddActionDialog, UpdateActionDialog } from '@/src/components/actions/ActionDialogs';
import { ActionList } from '@/src/components/actions/ActionList';
import { ConfirmDialog } from '@/src/components/ConfirmDialog';
import { Fact, FactGrid } from '@/src/components/Fact';
import { DialogOpener } from '@/src/components/DialogOpener';
import { FormError } from '@/src/components/FormError';
import { Parts } from '@/src/components/Parts';
import { PersonSelect } from '@/src/components/PersonSelect';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { dashboardAccess } from '@/src/lib/dashboard/visuals';
import { tomorrowIn } from '@/src/lib/format/tomorrow';
import { useRefresh } from '@/src/lib/use-refresh';
import type { MembershipRole } from '@/src/lib/tenant/types';
import type { MemberSummary } from '@/src/lib/members/types';
import { isActionOpen } from '@/src/lib/actions/types';
import { wroteDecision, type Decision } from '@/src/lib/decisions/types';
import {
  VALID_REVIEW_TRANSITIONS,
  isReviewClosed,
  type Review,
  type ReviewStage,
} from '@/src/lib/reviews/types';
import { EditReviewDialog, ReviewNotesDialog } from './ReviewEditDialogs';
import { ReviewSnapshot } from './ReviewSnapshot';

const WRITE_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'MANAGER'];
const APPROVE_ROLES: MembershipRole[] = ['OWNER', 'EXECUTIVE'];
const NONE = '__none__';

const STAGE_TONE: Record<ReviewStage, 'neutral' | 'accent' | 'positive' | 'caution' | 'alert'> = {
  SCHEDULED: 'neutral',
  IN_PREPARATION: 'accent',
  IN_PROGRESS: 'accent',
  COMPLETED: 'positive',
  REOPENED: 'caution',
};

const DECISION_TONE: Record<
  Decision['status'],
  'neutral' | 'accent' | 'positive' | 'caution' | 'alert'
> = {
  RECORDED: 'neutral',
  PENDING_APPROVAL: 'caution',
  APPROVED: 'positive',
  REJECTED: 'alert',
};

export function ReviewWorkspace({
  tenantId,
  initialReview,
  partnerName,
  members,
  currentRole,
  currentUserId,
}: {
  tenantId: string;
  initialReview: Review;
  partnerName: string | null;
  members: MemberSummary[];
  currentRole: MembershipRole;
  currentUserId: string;
}) {
  const formatDate = useWorkspaceDate();
  const formatDay = useWorkspaceDay();
  const t = useTranslations('reviews');
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  const router = useRouter();
  const [refreshing, refresh] = useRefresh();
  const canWrite = WRITE_ROLES.includes(currentRole);
  const canApprove = APPROVE_ROLES.includes(currentRole);

  const review = initialReview;
  const closed = isReviewClosed(review.stage);
  const canEdit = canWrite && !closed;
  const [editOpen, setEditOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [actionOpen, setActionOpen] = useState(false);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [ruling, setRuling] = useState<{ id: string; status: 'APPROVED' | 'REJECTED' } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = submitting || refreshing;
  const editingAction = review.actions?.find((a) => a.id === editingActionId);
  // An author may turn down their own decision, which only withdraws it, but not approve it.
  const mayReject = (d: Decision) => canApprove && d.status === 'PENDING_APPROVAL';
  const mayApprove = (d: Decision) => mayReject(d) && !wroteDecision(d, currentUserId);
  const decisionToRule = review.decisions?.find(
    (d) => d.id === ruling?.id && (ruling.status === 'APPROVED' ? mayApprove(d) : mayReject(d)),
  );
  const rulingAct =
    ruling?.status === 'APPROVED'
      ? 'approve'
      : decisionToRule && wroteDecision(decisionToRule, currentUserId)
        ? 'withdraw'
        : 'reject';
  const memberName = (userId: string | null) => members.find((m) => m.id === userId)?.name ?? '—';

  const handleSimpleTransition = async (stage: ReviewStage) => {
    setSubmitting(true);
    setError(null);
    try {
      await updateReview(tenantId, review.id, { version: review.version, stage });
      refresh();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRuling = async (
    decision: Decision,
    status: 'APPROVED' | 'REJECTED',
    note: string | undefined,
  ) => {
    await updateDecision(tenantId, decision.id, {
      version: decision.version,
      status,
      approvalNote: note,
    });
    refresh();
  };

  const listFormat = new Intl.ListFormat(locale, { type: 'conjunction' });
  const nextStages = VALID_REVIEW_TRANSITIONS[review.stage];
  const pendingDecisions = (review.decisions ?? []).filter(
    (d) => d.status === 'PENDING_APPROVAL',
  ).length;
  const openActions = (review.actions ?? []).filter((a) => isActionOpen(a.status)).length;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={partnerName ? `${t('eyebrow')} — ${partnerName}` : t('eyebrow')}
        title={review.period || formatDay(review.scheduledFor)}
        description={t('workspaceDescription')}
        actions={
          <Button variant="ghost" onClick={() => router.push('/reviews')} className="gap-1.5">
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t('backButton')}
          </Button>
        }
      />

      <FormError message={error} />

      <Card>
        <CardContent className="flex flex-col gap-4 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge label={t(`stage.${review.stage}`)} tone={STAGE_TONE[review.stage]} />
            {canEdit && (
              <DialogOpener busy={busy} variant="ghost" size="sm" onClick={() => setEditOpen(true)}>
                {t('editButton')}
              </DialogOpener>
            )}
          </div>

          {canWrite && closed && <p className="text-muted-body text-sm">{t('closedNote')}</p>}

          <FactGrid>
            <Fact label={t('ownerHeader')}>{memberName(review.ownerId)}</Fact>
            <Fact label={t('scheduledForLabel')}>{formatDay(review.scheduledFor)}</Fact>
            <Fact label={t('nextReviewLabel')}>
              {review.nextReviewAt ? formatDay(review.nextReviewAt) : '—'}
            </Fact>
            <Fact label={t('participantsLabel')}>
              {review.participantUserIds.length > 0
                ? listFormat.format(review.participantUserIds.map((id) => memberName(id)))
                : '—'}
            </Fact>
          </FactGrid>

          {review.snapshot && (
            <ReviewSnapshot
              snapshot={review.snapshot}
              capturedAt={review.snapshotAt}
              linkInitiatives={dashboardAccess(currentRole).canExecute}
            />
          )}

          {canWrite && nextStages.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-[var(--border-default)] pt-4">
              <p className="text-muted-body text-xs font-medium tracking-[var(--tracking-label)] uppercase">
                {t('availableTransitionsLabel')}
              </p>
              <div className="flex flex-wrap gap-2">
                {nextStages.map((stage) => {
                  const label = t('moveTo', { stage: t(`stage.${stage}`) });
                  return stage === 'COMPLETED' ? (
                    <DialogOpener
                      key={stage}
                      busy={busy}
                      variant="secondary"
                      size="sm"
                      onClick={() => setCompleteOpen(true)}
                    >
                      {label}
                    </DialogOpener>
                  ) : (
                    <Button
                      key={stage}
                      variant="secondary"
                      size="sm"
                      loading={busy}
                      onClick={() => handleSimpleTransition(stage)}
                    >
                      {label}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t('notesTitle')}</CardTitle>
            <CardDescription>{t('notesDescription')}</CardDescription>
          </div>
          {canEdit && (
            <DialogOpener
              busy={busy}
              size="sm"
              variant="secondary"
              onClick={() => setNotesOpen(true)}
            >
              {t(review.notes ? 'editNotesButton' : 'addNotesButton')}
            </DialogOpener>
          )}
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-3">
          {review.notes ? (
            <>
              <StatusBadge label={t(`notesClassification.${review.notesClassification}`)} />
              <p className="text-ink w-full text-sm break-words whitespace-pre-wrap">
                <bdi>{review.notes}</bdi>
              </p>
            </>
          ) : (
            <EmptyState title={t('noNotesTitle')} className="w-full" />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t('decisionsTitle')}</CardTitle>
            <CardDescription>{t('decisionsDescription')}</CardDescription>
          </div>
          {canEdit && (
            <DialogOpener
              busy={busy}
              size="sm"
              variant="secondary"
              onClick={() => setDecisionOpen(true)}
              className="gap-1.5"
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('addDecisionButton')}
            </DialogOpener>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {!review.decisions || review.decisions.length === 0 ? (
            <EmptyState title={t('noDecisionsTitle')} />
          ) : (
            review.decisions.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-[var(--border-default)] px-3 py-2"
              >
                {/* Never truncated: whoever approves this has to be able to read all of it. */}
                <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1 break-words whitespace-pre-wrap">
                  <p className="text-ink text-sm font-medium">
                    <bdi>{d.rationale}</bdi>
                  </p>
                  {d.alternatives && (
                    <p className="text-muted-body text-xs">
                      {t('alternativesLabel')}: <bdi>{d.alternatives}</bdi>
                    </p>
                  )}
                  {d.impact && (
                    <p className="text-muted-body text-xs">
                      {t('impactLabel')}: <bdi>{d.impact}</bdi>
                    </p>
                  )}
                  <p className="text-muted-body text-xs">
                    <Parts
                      items={[
                        d.type || t('untypedDecision'),
                        memberName(d.deciderId),
                        formatDay(d.effectiveDate),
                      ]}
                    />
                  </p>
                  {d.approvedById && (
                    <p className="text-muted-body text-xs">
                      {t(d.status === 'REJECTED' ? 'rejectedByLabel' : 'approvedByLabel')}:{' '}
                      <Parts
                        items={[memberName(d.approvedById), d.decidedAt && formatDate(d.decidedAt)]}
                      />
                    </p>
                  )}
                  {d.approvalNote && (
                    <p className="text-muted-body text-xs">
                      {t('approvalNoteLabel')}: <bdi>{d.approvalNote}</bdi>
                    </p>
                  )}
                  {canApprove &&
                    d.status === 'PENDING_APPROVAL' &&
                    wroteDecision(d, currentUserId) && (
                      <p className="text-muted-body text-xs">{t('ownDecisionNote')}</p>
                    )}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge
                    label={t(`decisionStatus.${d.status}`)}
                    tone={DECISION_TONE[d.status]}
                  />
                  {mayApprove(d) && (
                    <DialogOpener
                      busy={busy}
                      variant="ghost"
                      size="sm"
                      onClick={() => setRuling({ id: d.id, status: 'APPROVED' })}
                    >
                      {t('approveButton')}
                    </DialogOpener>
                  )}
                  {mayReject(d) && (
                    <DialogOpener
                      busy={busy}
                      variant="ghost"
                      size="sm"
                      onClick={() => setRuling({ id: d.id, status: 'REJECTED' })}
                    >
                      {t(wroteDecision(d, currentUserId) ? 'withdrawButton' : 'rejectButton')}
                    </DialogOpener>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t('followupsTitle')}</CardTitle>
            <CardDescription>{t('followupsDescription')}</CardDescription>
          </div>
          {canEdit && (
            <DialogOpener
              busy={busy}
              size="sm"
              variant="secondary"
              onClick={() => setActionOpen(true)}
              className="gap-1.5"
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('addActionButton')}
            </DialogOpener>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <ActionList
            actions={review.actions ?? []}
            emptyTitle={t('noActionsTitle')}
            memberName={memberName}
            canWrite={canWrite}
            parentClosed={closed}
            busy={busy}
            onUpdate={(action) => setEditingActionId(action.id)}
          />
        </CardContent>
      </Card>

      {/* Keyed by version: a form must never send old fields with a newer version. */}
      {canEdit && editOpen && (
        <EditReviewDialog
          key={`edit-${review.version}`}
          tenantId={tenantId}
          review={review}
          members={members}
          onClose={() => setEditOpen(false)}
          onSaved={refresh}
        />
      )}

      {canEdit && notesOpen && (
        <ReviewNotesDialog
          key={`notes-${review.version}`}
          tenantId={tenantId}
          review={review}
          onClose={() => setNotesOpen(false)}
          onSaved={refresh}
        />
      )}

      {ruling && decisionToRule && (
        <ConfirmDialog
          title={t(`${rulingAct}DialogTitle`)}
          description={t(`${rulingAct}DialogDescription`)}
          confirmLabel={t(`${rulingAct}Button`)}
          destructive={ruling.status === 'REJECTED'}
          reason={{ label: t('approvalNoteOptionalLabel') }}
          onConfirm={(note) => handleRuling(decisionToRule, ruling.status, note)}
          onClose={() => setRuling(null)}
        >
          <dl className="flex flex-col gap-3 text-sm">
            <Fact label={t('rationaleLabel')}>{decisionToRule.rationale}</Fact>
            {decisionToRule.alternatives && (
              <Fact label={t('alternativesLabel')}>{decisionToRule.alternatives}</Fact>
            )}
            {decisionToRule.impact && <Fact label={t('impactLabel')}>{decisionToRule.impact}</Fact>}
          </dl>
        </ConfirmDialog>
      )}

      {canEdit && completeOpen && (
        <CompleteReviewDialog
          open={completeOpen}
          onOpenChange={setCompleteOpen}
          tenantId={tenantId}
          review={review}
          pendingDecisions={pendingDecisions}
          openActions={openActions}
          onSaved={refresh}
        />
      )}

      {canEdit && decisionOpen && (
        <AddDecisionDialog
          open={decisionOpen}
          onOpenChange={setDecisionOpen}
          tenantId={tenantId}
          reviewId={review.id}
          members={members}
          onSaved={refresh}
        />
      )}

      {canEdit && actionOpen && (
        <AddActionDialog
          open={actionOpen}
          onOpenChange={setActionOpen}
          tenantId={tenantId}
          reviewId={review.id}
          members={members}
          onSaved={refresh}
        />
      )}

      {canWrite && editingAction && (
        <UpdateActionDialog
          key={`${editingAction.id}-${editingAction.version}`}
          open
          onOpenChange={(next) => {
            if (!next) setEditingActionId(null);
          }}
          tenantId={tenantId}
          action={editingAction}
          onSaved={refresh}
        />
      )}
    </div>
  );
}

function CompleteReviewDialog({
  open,
  onOpenChange,
  tenantId,
  review,
  pendingDecisions,
  openActions,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  review: Review;
  pendingDecisions: number;
  openActions: number;
  onSaved: () => void;
}) {
  const t = useTranslations('reviews');
  const apiErrorMessage = useApiErrorMessage();
  const timezone = useWorkspaceTimezone();
  const [nextReviewAt, setNextReviewAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = pendingDecisions > 0 || openActions > 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await updateReview(tenantId, review.id, {
        version: review.version,
        stage: 'COMPLETED',
        nextReviewAt: new Date(nextReviewAt).toISOString(),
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
            <DialogTitle>{t('completeDialogTitle')}</DialogTitle>
            <DialogDescription>{t('completeDialogDescription')}</DialogDescription>
          </DialogHeader>

          <FormError message={error} />
          {blocked && (
            <div role="status" className="text-status-alert text-sm">
              <p>{t('completeBlocked')}</p>
              <ul className="list-disc ps-5">
                {pendingDecisions > 0 && (
                  <li>{t('completeBlockedDecisions', { count: pendingDecisions })}</li>
                )}
                {openActions > 0 && <li>{t('completeBlockedActions', { count: openActions })}</li>}
              </ul>
            </div>
          )}

          <FormField id="review-next" label={t('nextReviewLabel')}>
            <DateInput
              id="review-next"
              required
              min={tomorrowIn(timezone)}
              value={nextReviewAt}
              onChange={(e) => setNextReviewAt(e.target.value)}
            />
          </FormField>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={blocked || !nextReviewAt} loading={submitting}>
              {t('completeButton')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddDecisionDialog({
  open,
  onOpenChange,
  tenantId,
  reviewId,
  members,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  reviewId: string;
  members: MemberSummary[];
  onSaved: () => void;
}) {
  const t = useTranslations('reviews');
  const apiErrorMessage = useApiErrorMessage();
  const [type, setType] = useState('');
  const [alternatives, setAlternatives] = useState('');
  const [rationale, setRationale] = useState('');
  const [deciderId, setDeciderId] = useState<string | null>(null);
  const [effectiveDate, setEffectiveDate] = useState('');
  const [impact, setImpact] = useState('');
  const [requiresApproval, setRequiresApproval] = useState(NONE);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await createDecisionForReview(tenantId, reviewId, {
        type: type || undefined,
        alternatives: alternatives || undefined,
        rationale,
        deciderId: deciderId ?? undefined,
        effectiveDate: new Date(effectiveDate).toISOString(),
        impact: impact || undefined,
        requiresApproval: requiresApproval === 'YES',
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
            <DialogTitle>{t('addDecisionButton')}</DialogTitle>
            <DialogDescription>{t('addDecisionDescription')}</DialogDescription>
          </DialogHeader>

          <FormError message={error} />

          <FormField id="decision-type" label={t('decisionTypeLabel')} hint={t('decisionTypeHint')}>
            <Input id="decision-type" value={type} onChange={(e) => setType(e.target.value)} />
          </FormField>

          <FormField id="decision-rationale" label={t('rationaleLabel')}>
            <Textarea
              id="decision-rationale"
              required
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
            />
          </FormField>

          <FormField id="decision-alternatives" label={t('alternativesLabel')}>
            <Textarea
              id="decision-alternatives"
              value={alternatives}
              onChange={(e) => setAlternatives(e.target.value)}
            />
          </FormField>

          <FormField id="decision-impact" label={t('impactLabel')}>
            <Textarea
              id="decision-impact"
              value={impact}
              onChange={(e) => setImpact(e.target.value)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="decision-decider" label={t('deciderLabel')} hint={t('deciderHint')}>
              <PersonSelect
                id="decision-decider"
                members={members}
                value={deciderId}
                onChange={setDeciderId}
                emptyLabel={t('deciderDefaultOption')}
              />
            </FormField>
            <FormField id="decision-date" label={t('effectiveDateLabel')}>
              <DateInput
                id="decision-date"
                required
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
              />
            </FormField>
          </div>

          <FormField
            id="decision-requires-approval"
            label={t('requiresApprovalLabel')}
            hint={t('requiresApprovalHint')}
          >
            <Select value={requiresApproval} onValueChange={setRequiresApproval}>
              <SelectTrigger id="decision-requires-approval">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('noApprovalOption')}</SelectItem>
                <SelectItem value="YES">{t('requiresApprovalOption')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!rationale || !effectiveDate} loading={submitting}>
              {t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
