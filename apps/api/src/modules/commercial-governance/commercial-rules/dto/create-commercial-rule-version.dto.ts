import { IsInt, IsObject, IsOptional, Max, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MAX_INT4, MIN_INT4 } from '../../../../common/limits';
import { IsOmittable, IsRealDate } from '../../../../common/validators';

export class CreateCommercialRuleVersionDto {
  /** { combinator: 'AND' | 'OR', conditions: [{ field, operator, value }] } — validated in the service against the approved operator catalog (RULE-01). */
  @ApiProperty()
  @IsObject()
  definition!: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsInt()
  @Min(MIN_INT4)
  @Max(MAX_INT4)
  precedence?: number;

  @ApiProperty()
  @IsRealDate()
  effectiveFrom!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsRealDate()
  effectiveTo?: string;
}
