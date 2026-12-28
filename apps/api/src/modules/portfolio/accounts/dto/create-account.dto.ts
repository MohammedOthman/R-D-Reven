import { IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsCompanyName, IsFeatureList, IsHeadcount, IsShortText } from './account-fields';

export class CreateAccountDto {
  @ApiProperty()
  @IsCompanyName()
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsShortText(200)
  domain?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsHeadcount()
  headcount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsShortText(120)
  hqCity?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsShortText(120)
  hqCountry?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsShortText(200)
  parentName?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsFeatureList()
  technologies?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsFeatureList()
  keywords?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsFeatureList()
  industryCodes?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsFeatureList()
  lists?: string[];
}
