const ARABIC_INDIC_ZERO = 0x0660;
const PERSIAN_ZERO = 0x06f0;

/**
 * Reads a number the way people type one here: `1,200`, `١٬٢٠٠`, `12.5`.
 * Returns null for anything else, so the form can say so. `Number()` would
 * give NaN, which JSON turns into null and the API then quietly stores.
 */
export function parseNumber(input: string): number | null {
  const ascii = input
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - ARABIC_INDIC_ZERO))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - PERSIAN_ZERO))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.');
  if (!/^[+-]?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(ascii)) return null;
  return Number(ascii.replace(/,/g, ''));
}
