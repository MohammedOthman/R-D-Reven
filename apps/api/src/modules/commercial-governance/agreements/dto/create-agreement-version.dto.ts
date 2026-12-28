import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsRealDate } from '../../../../common/validators';

export class CreateAgreementVersionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  initiativeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  terms?: string;

  @ApiProperty()
  @IsRealDate()
  effectiveFrom!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsRealDate()
  effectiveTo?: string;
}
