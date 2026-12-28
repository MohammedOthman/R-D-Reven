import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { prisma, type MembershipRole } from '@revn/db';
import { withReason } from '../../common/reason';

// §2.3's "Agreements/rules" row: Admin=Admin (full), Executive=Read,
// Manager=Metadata (drafts, edits, never approves), Reviewer=Review/approve
// (the "Legal Reviewer" persona) — approval authority sits with Reviewer
// here, unlike Decisions (Owner/Executive) or Outcomes (Owner/Admin/
// Reviewer-if-assigned). One matrix row, so agreement and commercial rule
// versions share it. Both kinds of request reach the same PATCH route
// (mirrors DecisionsController's WRITE_OR_APPROVE union); this file enforces
// which of the two a given person may actually do.
const WRITE_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'MANAGER'];
const APPROVE_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'REVIEWER'];

interface VersionState {
  version: number;
  approvalStatus: 'DRAFT' | 'APPROVED';
  createdById: string;
  contentEditorIds: string[];
}

export const versionChanged = () =>
  new ConflictException(
    withReason(
      'commercial.versionChanged',
      'This version was changed by someone else. Refresh and try again.',
    ),
  );

/** Whether this person may do this to this version, before looking at the content sent. */
export async function assertMayChangeVersion(
  tenantId: string,
  userId: string,
  current: VersionState,
  request: { approving: boolean; editing: boolean },
): Promise<void> {
  const { approving, editing } = request;
  const membership = await prisma.membership.findFirst({
    where: { tenantId, userId, status: 'ACTIVE' },
  });
  if (!membership || !(approving ? APPROVE_ROLES : WRITE_ROLES).includes(membership.role)) {
    throw new ForbiddenException(
      approving
        ? withReason(
            'commercial.approverRole',
            'Only an owner, admin or reviewer can approve a version.',
          )
        : withReason(
            'commercial.editorRole',
            'Only an owner, admin or manager can edit a version.',
          ),
    );
  }

  // INV-002: an effective (approved) version cannot be edited — only a
  // still-draft version's content is mutable.
  if (editing && current.approvalStatus === 'APPROVED') {
    throw new UnprocessableEntityException(
      withReason(
        'commercial.versionLocked',
        "This version is approved, so it can't be changed. Add a new version instead.",
      ),
    );
  }

  // An approval signs off the text as drafted. Accepting new text with it
  // would let an approver rewrite the terms and freeze them unseen.
  if (editing && approving) {
    throw new UnprocessableEntityException(
      withReason(
        'commercial.approveOrEdit',
        'Approve this version as drafted, or edit it first. You cannot do both in one step.',
      ),
    );
  }

  if (approving && current.approvalStatus === 'APPROVED') {
    throw new UnprocessableEntityException(
      withReason('commercial.alreadyApproved', 'This version is already approved.'),
    );
  }
}

/**
 * Nobody approves their own drafting, unless there is no one else who could:
 * a one-person organization would otherwise never get a version approved. That
 * exception is returned, to be recorded with the approval.
 */
export async function assertIndependentApprover(
  tenantId: string,
  userId: string,
  { createdById, contentEditorIds }: VersionState,
): Promise<{ soleApprover?: true }> {
  if (createdById !== userId && !contentEditorIds.includes(userId)) return {};
  const others = await prisma.membership.count({
    where: {
      tenantId,
      userId: { not: userId },
      status: 'ACTIVE',
      role: { in: APPROVE_ROLES },
      // A disabled account cannot sign in to approve anything.
      user: { status: 'ACTIVE' },
    },
  });
  if (others > 0) {
    throw new ForbiddenException(
      withReason(
        'commercial.ownDraft',
        'You wrote or edited this version, so someone else has to approve it.',
      ),
    );
  }
  return { soleApprover: true };
}

/** Adds the person to those who wrote the content, once. */
export const withEditor = ({ contentEditorIds }: VersionState, userId: string) =>
  contentEditorIds.includes(userId) ? contentEditorIds : [...contentEditorIds, userId];
