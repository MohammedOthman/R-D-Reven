import { IsIn, IsString, IsTimeZone, MaxLength, MinLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Trim } from '../../../../common/trim';
import { IsOmittable } from '../../../../common/validators';

export class UpdateTenantDto {
  @ApiPropertyOptional()
  @IsOmittable()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsTimeZone()
  @MaxLength(100)
  timezone?: string;

  @ApiPropertyOptional({ enum: ['en', 'ar'] })
  @IsOmittable()
  @IsIn(['en', 'ar'])
  locale?: string;
}
