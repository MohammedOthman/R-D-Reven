import { IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsRecordVersion } from '../../../../common/record-version';
import { IsOmittable, IsRealDate } from '../../../../common/validators';
import type { ReviewNotesClassification, ReviewStage } from '@revn/db';

const STAGES: ReviewStage[] = [
  'SCHEDULED',
  'IN_PREPARATION',
  'IN_PROGRESS',
  'COMPLETED',
  'REOPENED',
];
const CLASSIFICATIONS: ReviewNotesClassification[] = ['INTERNAL', 'SHAREABLE'];

export class UpdateReviewDto {
  @ApiProperty()
  @IsRecordVersion()
  version!: number;

  @ApiPropertyOptional({ enum: STAGES })
  @IsOmittable()
  @IsIn(STAGES)
  stage?: ReviewStage;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsRealDate()
  scheduledFor?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  period?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerId?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOmittable()
  @IsArray()
  @IsUUID(undefined, { each: true })
  participantUserIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  notes?: string | null;

  @ApiPropertyOptional({ enum: CLASSIFICATIONS })
  @IsOmittable()
  @IsIn(CLASSIFICATIONS)
  notesClassification?: ReviewNotesClassification;

  /** Required (with `stage: COMPLETED`) — REV-05/T-008's "next cadence handling." Also propagated onto the parent Partnership's own `nextReviewAt`. */
  @ApiPropertyOptional()
  @IsOmittable()
  @IsRealDate()
  nextReviewAt?: string;
}
