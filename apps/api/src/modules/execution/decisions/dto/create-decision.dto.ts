import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOmittable, IsRealDate } from '../../../../common/validators';

export class CreateDecisionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  type?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  alternatives?: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  rationale!: string;

  /** Defaults to the acting user when omitted. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  deciderId?: string;

  @ApiProperty()
  @IsRealDate()
  effectiveDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  impact?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  initiativeId?: string;

  /** DEC-02: a restricted decision needs an authorized approver who has not written any of it before it's final. */
  @ApiPropertyOptional()
  @IsOmittable()
  @IsBoolean()
  requiresApproval?: boolean;
}
