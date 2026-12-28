import { UnprocessableEntityException } from '@nestjs/common';
import { prisma } from '@revn/db';
import { withReason } from './reason';

/**
 * Every user id that arrives in a request body must belong to an active
 * member of the tenant. The foreign key alone only proves the user exists
 * somewhere, which would let one organization credit work to, and read the
 * name of, a person in another.
 */
export async function assertActiveMembers(
  tenantId: string,
  userIds: (string | null | undefined)[],
): Promise<void> {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return;
  const found = await prisma.membership.count({
    where: { tenantId, userId: { in: ids }, status: 'ACTIVE' },
  });
  if (found !== ids.length) {
    throw new UnprocessableEntityException(
      withReason(
        'common.inactiveMember',
        'Everyone assigned here must be an active member of this organization.',
      ),
    );
  }
}
