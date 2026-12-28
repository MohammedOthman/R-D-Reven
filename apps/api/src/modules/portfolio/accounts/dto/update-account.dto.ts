import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOmittable } from '../../../../common/validators';
import { IsCompanyName, IsFeatureList, IsHeadcount, IsShortText } from './account-fields';

/** A field left out stays as it is. Null clears it. */
export class UpdateAccountDto {
  /** The version the client last read. A mismatch is a 409, not a silent overwrite. */
  @ApiProperty()
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsCompanyName()
  name?: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsShortText(200)
  domain?: string | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  @IsHeadcount()
  headcount?: number | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsShortText(120)
  hqCity?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsShortText(120)
  hqCountry?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsShortText(200)
  parentName?: string | null;

  @ApiPropertyOptional({ nullable: true, type: [String] })
  @IsOptional()
  @IsFeatureList()
  technologies?: string[] | null;

  @ApiPropertyOptional({ nullable: true, type: [String] })
  @IsOptional()
  @IsFeatureList()
  keywords?: string[] | null;

  @ApiPropertyOptional({ nullable: true, type: [String] })
  @IsOptional()
  @IsFeatureList()
  industryCodes?: string[] | null;

  @ApiPropertyOptional({ nullable: true, type: [String] })
  @IsOptional()
  @IsFeatureList()
  lists?: string[] | null;

  /** ARCHIVED takes the company off the map and frees its domain. ACTIVE brings both back. */
  @ApiPropertyOptional({ enum: ['ACTIVE', 'ARCHIVED'] })
  @IsOmittable()
  @IsIn(['ACTIVE', 'ARCHIVED'])
  status?: 'ACTIVE' | 'ARCHIVED';
}
