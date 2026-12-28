/**
 * Formats a decimal the API sent as text, in the reader's locale. The text goes
 * to `Intl` as it is, because `Number()` would round a long one. Anything that
 * is not a number comes back unchanged.
 */
export function formatAmount(value: string | number, locale: string): string {
  const text = String(value).trim();
  if (!text || !Number.isFinite(Number(text))) return String(value);
  // Text is valid here (ES2023), but TypeScript's ES2022 signature only knows numbers.
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(
    text as unknown as number,
  );
}
