import { IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOmittable, IsRealDate } from '../../../common/validators';

export class ExportAuditEventsDto {
  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  objectType?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  objectId?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  actorId?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  action?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  correlationId?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsRealDate()
  from?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsRealDate()
  to?: string;
}

export class ListAuditEventsDto extends ExportAuditEventsDto {
  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  cursor?: string;

  /** Kept as text: anything that is not a number means the default page size. */
  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  limit?: string;
}
