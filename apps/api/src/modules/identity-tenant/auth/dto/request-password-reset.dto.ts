import { IsEmail } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Trim } from '../../../../common/trim';

export class RequestPasswordResetDto {
  @ApiProperty()
  @Trim()
  @IsEmail()
  email!: string;
}
