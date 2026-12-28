import { Fragment } from 'react';

/**
 * Short facts on one line, separated by dots. Each is isolated, because on an
 * Arabic page an English name next to a date would otherwise split the date
 * and print its pieces on both sides of the name.
 */
export function Parts({ items }: { items: (string | null | undefined)[] }) {
  return items
    .filter((item) => item)
    .map((item, index) => (
      <Fragment key={index}>
        {index > 0 && ' · '}
        <bdi>{item}</bdi>
      </Fragment>
    ));
}
