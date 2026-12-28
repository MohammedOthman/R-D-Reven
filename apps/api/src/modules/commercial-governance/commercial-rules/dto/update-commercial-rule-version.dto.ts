import { IsIn, IsInt, IsObject, IsOptional, Max, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MAX_INT4, MIN_INT4 } from '../../../../common/limits';
import { IsOmittable, IsRealDate } from '../../../../common/validators';

const SETTABLE_STATUSES = ['APPROVED'] as const;
type SettableStatus = (typeof SETTABLE_STATUSES)[number];

export class UpdateCommercialRuleVersionDto {
  /** The version the client last read — PRD §4.1 optimistic concurrency. */
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(MAX_INT4)
  version!: number;

  @ApiPropertyOptional({ enum: SETTABLE_STATUSES })
  @IsOmittable()
  @IsIn(SETTABLE_STATUSES)
  approvalStatus?: SettableStatus;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsObject()
  definition?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsInt()
  @Min(MIN_INT4)
  @Max(MAX_INT4)
  precedence?: number;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsRealDate()
  effectiveFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsRealDate()
  effectiveTo?: string;
}
