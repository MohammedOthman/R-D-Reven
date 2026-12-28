import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { PartnerStatus } from '@revn/db';
import { MAX_INT4 } from '../../../../common/limits';
import { IsOmittable } from '../../../../common/validators';
import { FIELD_LIMITS } from '../../field-limits';
import { Trim } from './create-partner.dto';

const STATUSES: PartnerStatus[] = ['ACTIVE', 'ARCHIVED'];

export class UpdatePartnerDto {
  /** The version the client last read — PRD §4.1 optimistic concurrency. A mismatch is a 409, not a silent overwrite. */
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(MAX_INT4)
  version!: number;

  @ApiPropertyOptional()
  @IsOmittable()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(FIELD_LIMITS.legalName)
  legalName?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(FIELD_LIMITS.displayName)
  displayName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(FIELD_LIMITS.segment)
  segment?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOmittable()
  @IsArray()
  @IsString({ each: true })
  domains?: string[];

  @ApiPropertyOptional({ enum: STATUSES })
  @IsOmittable()
  @IsIn(STATUSES)
  status?: PartnerStatus;
}
