import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsRecordVersion } from '../../../../common/record-version';
import { IsOmittable } from '../../../../common/validators';
import { IsOutcomeValue } from './outcome-value';

const SETTABLE_STATUSES = ['SUBMITTED', 'VERIFIED', 'REJECTED', 'VERIFICATION_REQUIRED'] as const;
type SettableStatus = (typeof SETTABLE_STATUSES)[number];

export class UpdateOutcomeDto {
  @ApiProperty()
  @IsRecordVersion()
  version!: number;

  @ApiPropertyOptional({ enum: SETTABLE_STATUSES })
  @IsOmittable()
  @IsIn(SETTABLE_STATUSES)
  status?: SettableStatus;

  /** Required on submission; may also reassign a submitted outcome. Nobody who worked on the outcome or its evidence can be its verifier. */
  @ApiPropertyOptional()
  @IsOmittable()
  @IsUUID()
  verifierId?: string;

  /** The verifier's note: required for VERIFICATION_REQUIRED, optional for VERIFIED. A rejection uses `rejectionReason`. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  verifierDisposition?: string;

  /** Required when moving to REJECTED. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  rejectionReason?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  type?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  claimedResult?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsOutcomeValue()
  value?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  unit?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  period?: string | null;
}
