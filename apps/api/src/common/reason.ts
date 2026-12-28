export type ReasonParams = Record<string, string | number>;

/**
 * The body for an exception a person will read. `message` is the English
 * sentence; `reason` is a stable id the web app uses to show the same thing in
 * Arabic, with `params` filling the `{gaps}`. An enum value passed as a param
 * is translated too.
 *
 *   throw new ConflictException(
 *     withReason('commercial.overlap', `Overlaps with version ${n}.`, { version: n }),
 *   );
 *
 * Every reason needs a line in apps/web/messages/api-errors-ar/<area>.json,
 * where <area> is the part before the dot. apps/web/tests/api-errors.test.ts
 * fails when one is missing.
 */
export function withReason(reason: string, message: string, params?: ReasonParams) {
  return { message, reason, ...(params ? { params } : {}) };
}
