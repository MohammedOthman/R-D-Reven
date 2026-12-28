'use client';

import { useWorkspaceDate, useWorkspaceDay } from '@/src/components/WorkspaceFormat';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Plus, Check, RotateCcw } from 'lucide-react';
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
import { updateInitiative, createMilestone, updateMilestone } from '@/src/lib/initiatives/client';
import { AddActionDialog, UpdateActionDialog } from '@/src/components/actions/ActionDialogs';
import { ActionList } from '@/src/components/actions/ActionList';
import { ConfirmDialog } from '@/src/components/ConfirmDialog';
import { Fact, FactGrid } from '@/src/components/Fact';
import { DialogOpener } from '@/src/components/DialogOpener';
import { FormError } from '@/src/components/FormError';
import { Parts } from '@/src/components/Parts';
import { PersonSelect } from '@/src/components/PersonSelect';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { useRefresh } from '@/src/lib/use-refresh';
import type { MembershipRole } from '@/src/lib/tenant/types';
import type { MemberSummary } from '@/src/lib/members/types';
import {
  COMPLETION_DISPOSITION_VALUES,
  INITIATIVE_HEALTH_VALUES,
  VALID_INITIATIVE_TRANSITIONS,
  isInitiativeClosed,
  type Initiative,
  type InitiativeStage,
  type Milestone,
} from '@/src/lib/initiatives/types';
import { SuccessMeasure, measureField } from './SuccessMeasure';

const WRITE_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'MANAGER'];
const NONE = '__none__';

const STAGE_TONE: Record<InitiativeStage, 'neutral' | 'accent' | 'positive' | 'caution' | 'alert'> =
  {
    DRAFT: 'neutral',
    PROPOSED: 'neutral',
    APPROVED: 'accent',
    ACTIVE: 'positive',
    BLOCKED: 'caution',
    COMPLETED: 'positive',
    CANCELLED: 'alert',
  };

export function InitiativeWorkspace({
  tenantId,
  initialInitiative,
  partnerName,
  members,
  currentRole,
}: {
  tenantId: string;
  initialInitiative: Initiative;
  partnerName: string | null;
  members: MemberSummary[];
  currentRole: MembershipRole;
}) {
  const formatDate = useWorkspaceDate();
  const formatDay = useWorkspaceDay();
  const t = useTranslations('initiatives');
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const [refreshing, refresh] = useRefresh();
  const canWrite = WRITE_ROLES.includes(currentRole);

  const initiative = initialInitiative;
  const closed = isInitiativeClosed(initiative.stage);
  const canEdit = canWrite && !closed;
  const [editOpen, setEditOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [milestoneOpen, setMilestoneOpen] = useState(false);
  const [actionOpen, setActionOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = submitting || refreshing;
  const editingAction = initiative.actions?.find((a) => a.id === editingActionId);
  const memberName = (userId: string | null) => members.find((m) => m.id === userId)?.name ?? '—';

  const handleSimpleTransition = async (stage: InitiativeStage) => {
    setSubmitting(true);
    setError(null);
    try {
      await updateInitiative(tenantId, initiative.id, { version: initiative.version, stage });
      refresh();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setSubmitting(false);
    }
  };

  const handleMilestoneToggle = async (milestone: Milestone) => {
    setSubmitting(true);
    setError(null);
    try {
      await updateMilestone(tenantId, initiative.id, milestone.id, {
        version: milestone.version,
        completed: !milestone.completedAt,
      });
      refresh();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (reason: string | undefined) => {
    await updateInitiative(tenantId, initiative.id, {
      version: initiative.version,
      stage: 'CANCELLED',
      lastTransitionReason: reason,
    });
    refresh();
  };

  const nextStages = VALID_INITIATIVE_TRANSITIONS[initiative.stage];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={partnerName ? `${t('eyebrow')} — ${partnerName}` : t('eyebrow')}
        title={initiative.objective}
        description={t('workspaceDescription')}
        actions={
          <Button variant="ghost" onClick={() => router.push('/initiatives')} className="gap-1.5">
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t('backButton')}
          </Button>
        }
      />

      <FormError message={error} />

      <Card>
        <CardContent className="flex flex-col gap-4 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge
              label={t(`stage.${initiative.stage}`)}
              tone={STAGE_TONE[initiative.stage]}
            />
            {initiative.health && (
              <StatusBadge
                label={t(`health.${initiative.health}`)}
                tone={
                  initiative.health === 'HEALTHY'
                    ? 'positive'
                    : initiative.health === 'CRITICAL'
                      ? 'alert'
                      : 'caution'
                }
              />
            )}
            {canEdit && (
              <DialogOpener busy={busy} variant="ghost" size="sm" onClick={() => setEditOpen(true)}>
                {t('editButton')}
              </DialogOpener>
            )}
          </div>

          {canWrite && closed && <p className="text-muted-body text-sm">{t('closedNote')}</p>}

          <FactGrid>
            <Fact label={t('ownerHeader')}>{memberName(initiative.ownerId)}</Fact>
            <Fact label={t('startDateLabel')}>
              {initiative.startDate ? formatDay(initiative.startDate) : '—'}
            </Fact>
            <Fact label={t('targetDateLabel')}>
              {initiative.targetDate ? formatDay(initiative.targetDate) : '—'}
            </Fact>
            <Fact label={t('visibilityLabel')}>{t(`visibility.${initiative.visibility}`)}</Fact>
            {initiative.completedAt && (
              <Fact label={t('completedOnLabel')}>{formatDate(initiative.completedAt)}</Fact>
            )}
            {initiative.completionDisposition && (
              <Fact label={t('completionDispositionLabel')}>
                {t(`disposition.${initiative.completionDisposition}`)}
              </Fact>
            )}
            {initiative.remainingActionsTreatment && (
              <Fact label={t('remainingActionsTreatmentLabel')}>
                {t(`treatment.${initiative.remainingActionsTreatment}`)}
              </Fact>
            )}
          </FactGrid>
          {(initiative.completionOverrideReason || initiative.lastTransitionReason) && (
            <dl className="flex flex-col gap-4 text-sm">
              {initiative.completionOverrideReason && (
                <Fact label={t('completionOverrideReasonLabel')}>
                  {initiative.completionOverrideReason}
                </Fact>
              )}
              {initiative.lastTransitionReason && (
                <Fact label={t('transitionReasonLabel')}>{initiative.lastTransitionReason}</Fact>
              )}
            </dl>
          )}

          <SuccessMeasure measure={initiative.successMeasure} />

          {canWrite && nextStages.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-[var(--border-default)] pt-4">
              <p className="text-muted-body text-xs font-medium tracking-[var(--tracking-label)] uppercase">
                {t('availableTransitionsLabel')}
              </p>
              <div className="flex flex-wrap gap-2">
                {nextStages.map((stage) => {
                  const label = t('moveTo', { stage: t(`stage.${stage}`) });
                  return stage === 'COMPLETED' || stage === 'CANCELLED' ? (
                    <DialogOpener
                      key={stage}
                      busy={busy}
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        stage === 'COMPLETED' ? setCompleteOpen(true) : setCancelOpen(true)
                      }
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
            <CardTitle>{t('milestonesTitle')}</CardTitle>
            <CardDescription>{t('milestonesDescription')}</CardDescription>
          </div>
          {canEdit && (
            <DialogOpener
              busy={busy}
              size="sm"
              variant="secondary"
              onClick={() => setMilestoneOpen(true)}
              className="gap-1.5"
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('addMilestoneButton')}
            </DialogOpener>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {!initiative.milestones || initiative.milestones.length === 0 ? (
            <EmptyState title={t('noMilestonesTitle')} />
          ) : (
            initiative.milestones.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-default)] px-3 py-2"
              >
                <div className="min-w-0 break-words">
                  <p
                    className={`text-sm font-medium ${m.completedAt ? 'text-muted-body line-through' : 'text-ink'}`}
                  >
                    {m.title}
                  </p>
                  <p className="text-muted-body text-xs">
                    <Parts items={[formatDay(m.targetDate), memberName(m.ownerId)]} />
                  </p>
                  {m.completionRule && (
                    <p className="text-muted-body text-xs whitespace-pre-wrap">
                      {t('completionRuleLabel')}: <bdi>{m.completionRule}</bdi>
                    </p>
                  )}
                </div>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={busy}
                    onClick={() => handleMilestoneToggle(m)}
                    className="gap-1.5"
                  >
                    {m.completedAt ? (
                      <>
                        <RotateCcw className="size-4" aria-hidden="true" />
                        {t('reopenButton')}
                      </>
                    ) : (
                      <>
                        <Check className="size-4" aria-hidden="true" />
                        {t('completeButton')}
                      </>
                    )}
                  </Button>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t('actionsTitle')}</CardTitle>
            <CardDescription>{t('actionsDescription')}</CardDescription>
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
            actions={initiative.actions ?? []}
            emptyTitle={t('noActionsTitle')}
            memberName={memberName}
            canWrite={canWrite}
            parentClosed={closed}
            busy={busy}
            onUpdate={(action) => setEditingActionId(action.id)}
          />
        </CardContent>
      </Card>

      {/* Keyed by version: if newer data lands while a form is open, the form
          must start again from it. Old fields sent with the new version would
          pass the conflict check and undo someone's change. */}
      {canEdit && editOpen && (
        <EditInitiativeDialog
          key={initiative.version}
          open={editOpen}
          onOpenChange={setEditOpen}
          tenantId={tenantId}
          initiative={initiative}
          members={members}
          onSaved={refresh}
        />
      )}

      {canEdit && completeOpen && (
        <CompleteInitiativeDialog
          open={completeOpen}
          onOpenChange={setCompleteOpen}
          tenantId={tenantId}
          initiative={initiative}
          hasBlockedActions={(initiative.actions ?? []).some((a) => a.status === 'BLOCKED')}
          onSaved={refresh}
        />
      )}

      {canEdit && milestoneOpen && (
        <MilestoneDialog
          open={milestoneOpen}
          onOpenChange={setMilestoneOpen}
          tenantId={tenantId}
          initiativeId={initiative.id}
          members={members}
          onSaved={refresh}
        />
      )}

      {canEdit && actionOpen && (
        <AddActionDialog
          open={actionOpen}
          onOpenChange={setActionOpen}
          tenantId={tenantId}
          initiativeId={initiative.id}
          members={members}
          milestones={initiative.milestones ?? []}
          onSaved={refresh}
        />
      )}

      {canEdit && cancelOpen && (
        <ConfirmDialog
          title={t('cancelInitiativeTitle')}
          description={t('cancelInitiativeDescription', { objective: initiative.objective })}
          confirmLabel={t('cancelInitiativeConfirm')}
          reason={{ label: t('reasonOptionalLabel'), hint: t('reasonOptionalHint') }}
          onConfirm={handleCancel}
          onClose={() => setCancelOpen(false)}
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

function EditInitiativeDialog({
  open,
  onOpenChange,
  tenantId,
  initiative,
  members,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  initiative: Initiative;
  members: MemberSummary[];
  onSaved: () => void;
}) {
  const t = useTranslations('initiatives');
  const apiErrorMessage = useApiErrorMessage();
  const measure = initiative.successMeasure;
  const [objective, setObjective] = useState(initiative.objective);
  const [ownerId, setOwnerId] = useState(initiative.ownerId);
  const [health, setHealth] = useState(initiative.health ?? NONE);
  const [startDate, setStartDate] = useState(initiative.startDate?.slice(0, 10) ?? '');
  const [targetDate, setTargetDate] = useState(initiative.targetDate?.slice(0, 10) ?? '');
  const [smType, setSmType] = useState(measureField(measure, 'type'));
  const [smTarget, setSmTarget] = useState(measureField(measure, 'target'));
  const [smUnit, setSmUnit] = useState(measureField(measure, 'unit'));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await updateInitiative(tenantId, initiative.id, {
        version: initiative.version,
        objective,
        ownerId,
        startDate: startDate ? new Date(startDate).toISOString() : null,
        targetDate: targetDate ? new Date(targetDate).toISOString() : null,
        health: health === NONE ? null : (health as Initiative['health'] & string),
        successMeasure:
          smType || smTarget || smUnit
            ? { ...measure, type: smType, target: smTarget, unit: smUnit }
            : null,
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
            <DialogTitle>{t('editDialogTitle')}</DialogTitle>
            <DialogDescription>{t('editDialogDescription')}</DialogDescription>
          </DialogHeader>

          <FormError message={error} />

          <FormField id="edit-objective" label={t('objectiveLabel')}>
            <Input
              id="edit-objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="edit-owner" label={t('ownerLabel')}>
              <PersonSelect
                id="edit-owner"
                members={members}
                value={ownerId}
                onChange={setOwnerId}
                emptyLabel={t('noneOption')}
              />
            </FormField>
            <FormField id="edit-health" label={t('healthLabel')}>
              <Select value={health} onValueChange={setHealth}>
                <SelectTrigger id="edit-health">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t('noneOption')}</SelectItem>
                  {INITIATIVE_HEALTH_VALUES.map((h) => (
                    <SelectItem key={h} value={h}>
                      {t(`health.${h}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="edit-start-date" label={t('startDateLabel')}>
              <DateInput
                id="edit-start-date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </FormField>
            <FormField id="edit-target-date" label={t('targetDateLabel')}>
              <DateInput
                id="edit-target-date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </FormField>
          </div>

          <FormField
            id="edit-sm-type"
            label={t('successMeasureTypeLabel')}
            hint={t('successMeasureHint')}
          >
            <Input id="edit-sm-type" value={smType} onChange={(e) => setSmType(e.target.value)} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="edit-sm-target" label={t('successMeasureTargetLabel')}>
              <Input
                id="edit-sm-target"
                value={smTarget}
                onChange={(e) => setSmTarget(e.target.value)}
              />
            </FormField>
            <FormField id="edit-sm-unit" label={t('successMeasureUnitLabel')}>
              <Input id="edit-sm-unit" value={smUnit} onChange={(e) => setSmUnit(e.target.value)} />
            </FormField>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" loading={submitting}>
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CompleteInitiativeDialog({
  open,
  onOpenChange,
  tenantId,
  initiative,
  hasBlockedActions,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  initiative: Initiative;
  hasBlockedActions: boolean;
  onSaved: () => void;
}) {
  const t = useTranslations('initiatives');
  const apiErrorMessage = useApiErrorMessage();
  const [disposition, setDisposition] = useState(NONE);
  const [treatment, setTreatment] = useState(NONE);
  const [overrideReason, setOverrideReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await updateInitiative(tenantId, initiative.id, {
        version: initiative.version,
        stage: 'COMPLETED',
        completionDisposition: disposition as Initiative['completionDisposition'] & string,
        remainingActionsTreatment: treatment as Initiative['remainingActionsTreatment'] & string,
        completionOverrideReason: hasBlockedActions ? overrideReason : undefined,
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

          <FormField id="complete-disposition" label={t('completionDispositionLabel')}>
            <Select value={disposition} onValueChange={setDisposition}>
              <SelectTrigger id="complete-disposition">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('noneOption')}</SelectItem>
                {COMPLETION_DISPOSITION_VALUES.map((d) => (
                  <SelectItem key={d} value={d}>
                    {t(`disposition.${d}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField id="complete-treatment" label={t('remainingActionsTreatmentLabel')}>
            <Select value={treatment} onValueChange={setTreatment}>
              <SelectTrigger id="complete-treatment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('noneOption')}</SelectItem>
                <SelectItem value="CANCEL_REMAINING">{t('treatment.CANCEL_REMAINING')}</SelectItem>
                <SelectItem value="LEAVE_OPEN">{t('treatment.LEAVE_OPEN')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>

          {hasBlockedActions && (
            <FormField
              id="complete-override"
              label={t('completionOverrideReasonLabel')}
              hint={t('completionOverrideReasonHint')}
            >
              <Textarea
                id="complete-override"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
              />
            </FormField>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={
                disposition === NONE ||
                treatment === NONE ||
                (hasBlockedActions && !overrideReason.trim())
              }
              loading={submitting}
            >
              {t('completeButton')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MilestoneDialog({
  open,
  onOpenChange,
  tenantId,
  initiativeId,
  members,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  initiativeId: string;
  members: MemberSummary[];
  onSaved: () => void;
}) {
  const t = useTranslations('initiatives');
  const apiErrorMessage = useApiErrorMessage();
  const [title, setTitle] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [completionRule, setCompletionRule] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await createMilestone(tenantId, initiativeId, {
        title,
        targetDate: new Date(targetDate).toISOString(),
        ownerId: ownerId ?? undefined,
        completionRule: completionRule || undefined,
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
            <DialogTitle>{t('addMilestoneButton')}</DialogTitle>
          </DialogHeader>

          <FormError message={error} />

          <FormField id="milestone-title" label={t('milestoneTitleLabel')}>
            <Input
              id="milestone-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </FormField>
          <FormField id="milestone-date" label={t('targetDateLabel')}>
            <DateInput
              id="milestone-date"
              required
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </FormField>
          <FormField id="milestone-owner" label={t('ownerLabel')}>
            <PersonSelect
              id="milestone-owner"
              members={members}
              value={ownerId}
              onChange={setOwnerId}
              emptyLabel={t('noneOption')}
            />
          </FormField>
          <FormField
            id="milestone-rule"
            label={t('completionRuleLabel')}
            hint={t('completionRuleHint')}
          >
            <Input
              id="milestone-rule"
              value={completionRule}
              onChange={(e) => setCompletionRule(e.target.value)}
            />
          </FormField>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!title || !targetDate} loading={submitting}>
              {t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
