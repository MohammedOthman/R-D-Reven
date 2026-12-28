import { IsArray, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOmittable, IsRealDate } from '../../../../common/validators';

export class CreateReviewDto {
  @ApiProperty()
  @IsUUID()
  partnershipId!: string;

  @ApiProperty()
  @IsRealDate()
  scheduledFor!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  period?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOmittable()
  @IsArray()
  @IsUUID(undefined, { each: true })
  participantUserIds?: string[];
}
