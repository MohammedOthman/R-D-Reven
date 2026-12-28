import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsRecordVersion } from '../../../../common/record-version';
import { IsOmittable, IsRealDate } from '../../../../common/validators';
import type { ActionStatus } from '@revn/db';

const STATUSES: ActionStatus[] = ['OPEN', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED'];

export class UpdateActionDto {
  @ApiProperty()
  @IsRecordVersion()
  version!: number;

  @ApiPropertyOptional({ enum: STATUSES })
  @IsOmittable()
  @IsIn(STATUSES)
  status?: ActionStatus;

  /** Required by the service when moving `status` to BLOCKED. */
  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  @MaxLength(2000)
  blockerReason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  completionNote?: string | null;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  milestoneId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  assigneeUserId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  assigneeExternalName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsRealDate()
  dueDate?: string | null;
}
