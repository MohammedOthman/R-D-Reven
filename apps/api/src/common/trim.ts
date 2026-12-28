import { Transform } from 'class-transformer';

/** Drops surrounding spaces before validation, so a name of only spaces fails `@MinLength(1)`. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
