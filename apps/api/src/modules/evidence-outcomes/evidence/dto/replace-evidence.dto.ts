import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOmittable, IsRealDate } from '../../../../common/validators';
import { EVIDENCE_CLASSIFICATIONS, type EvidenceClassificationValue } from '../../classification';

// EVD-04: replacing evidence creates a new version — it never overwrites
// the prior material file.
export class ReplaceEvidenceDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  source!: string;

  @ApiProperty()
  @IsRealDate()
  observedAt!: string;

  @ApiPropertyOptional({ enum: EVIDENCE_CLASSIFICATIONS })
  @IsOmittable()
  @IsIn(EVIDENCE_CLASSIFICATIONS)
  classification?: EvidenceClassificationValue;
}
