import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsRecordVersion } from '../../../../common/record-version';
import { IsOmittable, IsRealDate } from '../../../../common/validators';
import { MAX_MILESTONE_ORDER } from './create-milestone.dto';

export class UpdateMilestoneDto {
  @ApiProperty()
  @IsRecordVersion()
  version!: number;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsRealDate()
  targetDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  completionRule?: string | null;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsInt()
  @Min(0)
  @Max(MAX_MILESTONE_ORDER)
  order?: number;

  /** Toggles `completedAt` — true sets it to now, false clears it. */
  @ApiPropertyOptional()
  @IsOmittable()
  @IsBoolean()
  completed?: boolean;
}
