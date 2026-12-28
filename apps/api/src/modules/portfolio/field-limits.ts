/** Longest accepted text per field, shared by the manual forms and CSV import. */
export const FIELD_LIMITS = {
  legalName: 200,
  displayName: 200,
  segment: 100,
  motion: 100,
  objective: 2000,
  cadence: 100,
} as const;
