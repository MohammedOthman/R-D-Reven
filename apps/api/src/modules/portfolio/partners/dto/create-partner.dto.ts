import { IsArray, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOmittable } from '../../../../common/validators';
import { FIELD_LIMITS } from '../../field-limits';

/** Runs before the checks below, so a name of only spaces counts as empty. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

export class CreatePartnerDto {
  @ApiProperty()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(FIELD_LIMITS.legalName)
  legalName!: string;

  /** Defaults to `legalName` in the service when omitted — PRD §4.2 lists "legal/display name" without saying the two must differ. */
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
}
