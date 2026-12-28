import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { PartnershipHealth, PartnershipStage } from '@revn/db';
import { MAX_INT4 } from '../../../../common/limits';
import { IsOmittable, IsRealDate } from '../../../../common/validators';
import { FIELD_LIMITS } from '../../field-limits';

const STAGES: PartnershipStage[] = [
  'PROSPECT',
  'QUALIFIED',
  'PLANNING',
  'ACTIVE',
  'AT_RISK',
  'PAUSED',
  'TERMINATED',
  'ARCHIVED',
];

const HEALTH_VALUES: PartnershipHealth[] = ['HEALTHY', 'NEEDS_ATTENTION', 'CRITICAL'];

export class UpdatePartnershipDto {
  /** The version the client last read — PRD §4.1 optimistic concurrency. A mismatch is a 409, not a silent overwrite. */
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(MAX_INT4)
  version!: number;

  @ApiPropertyOptional({ enum: STAGES })
  @IsOmittable()
  @IsIn(STAGES)
  stage?: PartnershipStage;

  /** PORT-04: transition reasons are enforced by the service for the At Risk, Paused and Terminated transitions — not validated here since that depends on the target stage. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  transitionReason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  sponsorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(FIELD_LIMITS.motion)
  motion?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(FIELD_LIMITS.objective)
  objective?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(FIELD_LIMITS.cadence)
  cadence?: string;

  @ApiPropertyOptional({ enum: HEALTH_VALUES })
  @IsOptional()
  @IsIn(HEALTH_VALUES)
  health?: PartnershipHealth;

  @ApiPropertyOptional()
  @IsOptional()
  @IsRealDate()
  nextReviewAt?: string;
}
