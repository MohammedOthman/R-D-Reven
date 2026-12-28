import { IsIn } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import type { MembershipRole, MembershipStatus } from '@revn/db';
import { IsOmittable } from '../../../../common/validators';

const ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'EXECUTIVE', 'MANAGER', 'REVIEWER', 'GUEST'];
const STATUSES: MembershipStatus[] = ['ACTIVE', 'SUSPENDED', 'REMOVED'];

export class UpdateMemberDto {
  @ApiPropertyOptional({ enum: ROLES })
  @IsOmittable()
  @IsIn(ROLES)
  role?: MembershipRole;

  @ApiPropertyOptional({ enum: STATUSES })
  @IsOmittable()
  @IsIn(STATUSES)
  status?: MembershipStatus;
}
