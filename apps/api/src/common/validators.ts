import { applyDecorators } from '@nestjs/common';
import { ValidateBy, ValidateIf, isISO8601 } from 'class-validator';

/**
 * The field may be left out, but not sent as null. `@IsOptional()` skips
 * every check for null as well, so null reaches a NOT NULL column and fails
 * as a 500. Keep `@IsOptional()` for fields where null means "clear this".
 */
export const IsOmittable = () => ValidateIf((_object, value) => value !== undefined);

const DAY_OR_INSTANT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2}))?$/;

/**
 * A calendar day, or an instant with its offset, that really exists.
 * `@IsDateString()` also accepts week dates, which `Date` cannot read, and
 * 31 February, which `Date` turns into 3 March.
 */
export const IsRealDate = () =>
  applyDecorators(
    ValidateBy({
      name: 'isRealDate',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          DAY_OR_INSTANT.test(value) &&
          isISO8601(value, { strict: true }) &&
          !Number.isNaN(new Date(value).getTime()),
        defaultMessage: () => '$property must be a real date such as 2027-03-31',
      },
    }),
  );
