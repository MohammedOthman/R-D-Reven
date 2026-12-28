'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  Button,
  DateInput,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@revn/ui';
import { FormError } from '@/src/components/FormError';
import { PeoplePicker } from '@/src/components/PeoplePicker';
import { PersonSelect } from '@/src/components/PersonSelect';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import type { MemberSummary } from '@/src/lib/members/types';
import { updateReview } from '@/src/lib/reviews/client';
import {
  REVIEW_NOTES_CLASSIFICATIONS,
  type Review,
  type ReviewNotesClassification,
} from '@/src/lib/reviews/types';

interface Props {
  tenantId: string;
  review: Review;
  onClose: () => void;
  onSaved: () => void;
}

/** The frame both dialogs share: one form that saves some fields of the review. */
function ReviewForm({
  tenantId,
  review,
  onClose,
  onSaved,
  title,
  description,
  disabled,
  fields,
  children,
}: Props & {
  title: string;
  description: string;
  disabled?: boolean;
  fields: () => Omit<Parameters<typeof updateReview>[2], 'version'>;
  children: ReactNode;
}) {
  const t = useTranslations('reviews');
  const apiErrorMessage = useApiErrorMessage();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await updateReview(tenantId, review.id, { version: review.version, ...fields() });
      onClose();
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t('genericError')));
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel={t('cancel')}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          {children}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={disabled} loading={submitting}>
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditReviewDialog({ members, ...props }: Props & { members: MemberSummary[] }) {
  const { review } = props;
  const t = useTranslations('reviews');
  const [scheduledFor, setScheduledFor] = useState(review.scheduledFor.slice(0, 10));
  const [period, setPeriod] = useState(review.period ?? '');
  const [ownerId, setOwnerId] = useState(review.ownerId);
  const [participantUserIds, setParticipantUserIds] = useState(review.participantUserIds);

  return (
    <ReviewForm
      {...props}
      title={t('editDialogTitle')}
      description={t('editDialogDescription')}
      disabled={!scheduledFor}
      fields={() => ({
        scheduledFor: new Date(scheduledFor).toISOString(),
        period: period.trim() || null,
        ownerId,
        participantUserIds,
      })}
    >
      <FormField id="edit-review-date" label={t('scheduledForLabel')}>
        <DateInput
          id="edit-review-date"
          required
          value={scheduledFor}
          onChange={(e) => setScheduledFor(e.target.value)}
        />
      </FormField>
      <FormField id="edit-review-period" label={t('periodLabel')} hint={t('periodHint')}>
        <Input id="edit-review-period" value={period} onChange={(e) => setPeriod(e.target.value)} />
      </FormField>
      <FormField id="edit-review-owner" label={t('ownerLabel')}>
        <PersonSelect
          id="edit-review-owner"
          members={members}
          value={ownerId}
          onChange={setOwnerId}
          emptyLabel={t('noneOption')}
        />
      </FormField>
      <PeoplePicker
        legend={t('participantsLabel')}
        members={members}
        value={participantUserIds}
        onChange={setParticipantUserIds}
      />
    </ReviewForm>
  );
}

export function ReviewNotesDialog(props: Props) {
  const { review } = props;
  const t = useTranslations('reviews');
  const [notes, setNotes] = useState(review.notes ?? '');
  const [notesClassification, setNotesClassification] = useState(review.notesClassification);

  return (
    <ReviewForm
      {...props}
      title={t('notesDialogTitle')}
      description={t('notesDialogDescription')}
      fields={() => ({ notes: notes.trim() || null, notesClassification })}
    >
      <FormField id="review-notes" label={t('notesLabel')}>
        <Textarea
          id="review-notes"
          rows={8}
          maxLength={10000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </FormField>
      <FormField
        id="review-notes-classification"
        label={t('notesClassificationLabel')}
        hint={t('notesClassificationHint')}
      >
        <Select
          value={notesClassification}
          onValueChange={(value) => setNotesClassification(value as ReviewNotesClassification)}
        >
          <SelectTrigger id="review-notes-classification">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REVIEW_NOTES_CLASSIFICATIONS.map((value) => (
              <SelectItem key={value} value={value}>
                {t(`notesClassification.${value}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
    </ReviewForm>
  );
}
