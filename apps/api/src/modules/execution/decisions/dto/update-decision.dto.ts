import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsRecordVersion } from '../../../../common/record-version';
import { IsOmittable, IsRealDate } from '../../../../common/validators';

const SETTABLE_STATUSES = ['APPROVED', 'REJECTED'] as const;
type SettableStatus = (typeof SETTABLE_STATUSES)[number];

export class UpdateDecisionDto {
  @ApiProperty()
  @IsRecordVersion()
  version!: number;

  /** Only APPROVED/REJECTED are settable here — RECORDED/PENDING_APPROVAL are system-assigned at creation. */
  @ApiPropertyOptional({ enum: SETTABLE_STATUSES })
  @IsOmittable()
  @IsIn(SETTABLE_STATUSES)
  status?: SettableStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  approvalNote?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  type?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  alternatives?: string | null;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  rationale?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsRealDate()
  effectiveDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  impact?: string | null;
}
