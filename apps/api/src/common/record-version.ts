import { applyDecorators } from '@nestjs/common';
import { IsInt, Max, Min } from 'class-validator';

/** The largest value an int4 column holds; anything above it fails as a 500. */
const INT4_MAX = 2_147_483_647;

/** The version the client last read — PRD §4.1 optimistic concurrency. */
export const IsRecordVersion = () => applyDecorators(IsInt(), Min(1), Max(INT4_MAX));
