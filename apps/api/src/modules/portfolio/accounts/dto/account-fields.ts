import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const INT4_MAX = 2_147_483_647;

/** Adding a company and editing one check each field the same way, so the checks live here once. */
export const IsCompanyName = () =>
  applyDecorators(IsString(), MaxLength(200), Matches(/\S/, { message: 'name must not be blank' }));

export const IsShortText = (max: number) => applyDecorators(IsString(), MaxLength(max));

export const IsHeadcount = () =>
  applyDecorators(
    Type(() => Number),
    IsInt(),
    Min(0),
    Max(INT4_MAX),
  );

/** Tools, focus areas, sector codes and lists: short entries, without blanks or repeats. */
export const IsFeatureList = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) => tidy(value)),
    IsArray(),
    ArrayMaxSize(200),
    IsString({ each: true }),
    MaxLength(120, { each: true }),
  );

function tidy(value: unknown): unknown {
  // Anything that is not a list of strings is left as it came, for the checks to refuse.
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return value;
  const seen = new Set<string>();
  return value
    .map((item) => item.trim())
    .filter((item) => {
      const key = item.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
