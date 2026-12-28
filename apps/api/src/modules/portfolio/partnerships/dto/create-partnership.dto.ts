import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsRealDate } from '../../../../common/validators';
import { FIELD_LIMITS } from '../../field-limits';

/**
 * PORT-03: "Create relationship under partner/program with owner, sponsor,
 * objective, motion and cadence." Program doesn't exist as an entity yet
 * (deliberately deferred — see docs/DECISIONS.md), so it's omitted here.
 * Every field is optional at creation — Table 67 only starts gating `owner`
 * from the Qualified stage onward, and a brand-new relationship starts at
 * Prospect.
 */
export class CreatePartnershipDto {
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

  @ApiPropertyOptional()
  @IsOptional()
  @IsRealDate()
  nextReviewAt?: string;
}
