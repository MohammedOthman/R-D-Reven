import { Matches } from 'class-validator';

/** What `numeric(18,4)` holds exactly: more would be rounded or refused by Postgres. */
export const IsOutcomeValue = () =>
  Matches(/^-?(\d{1,14}(\.\d{1,4})?|\.\d{1,4})$/, {
    message: '$property must be a number with up to 14 digits before the point and 4 after it',
  });
