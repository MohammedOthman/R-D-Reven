import { BlockList, isIP, isIPv4 } from 'node:net';

const PRIVATE = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  PRIVATE.addSubnet(network, prefix, 'ipv4');
}
PRIVATE.addSubnet('::', 127, 'ipv6');
PRIVATE.addSubnet('fc00::', 7, 'ipv6');
PRIVATE.addSubnet('fe80::', 10, 'ipv6');

/** One entry of X-Forwarded-For, without the port or brackets some proxies add. */
function readAddress(entry: string): string | null {
  const value = entry.trim();
  const bare = /^\[(.+)\](?::\d+)?$/.exec(value)?.[1] ?? value.replace(/^([\d.]+):\d+$/, '$1');
  const address = bare.replace(/^::ffff:(?=\d+\.)/i, '');
  return isIP(address) ? address : null;
}

/** One IPv6 customer holds a whole /64, so the last half says nothing about who is calling. */
function network(address: string): string {
  if (isIPv4(address)) return address;
  const [head = '', tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right].slice(0, 4);
  return `${groups.map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

/**
 * Who is calling, for attempt limits only. Everything reaches the API through
 * the platform's proxy and then Next, so the socket is always 127.0.0.1. Each
 * proxy appends the address it was called from: the right-most public one was
 * written by the platform, while anything further left may be the caller's
 * invention. It can still be an edge server many people share, so limits that
 * use it alone must be generous.
 */
export function clientAddress(
  forwardedFor: string | string[] | undefined,
  socketAddress: string | undefined,
): string {
  const addresses = [forwardedFor ?? []]
    .flat()
    .join(',')
    .split(',')
    .map(readAddress)
    .filter((address) => address !== null);
  const publicAddress = addresses
    .filter((address) => !PRIVATE.check(address, isIPv4(address) ? 'ipv4' : 'ipv6'))
    .at(-1);
  return network(publicAddress ?? readAddress(socketAddress ?? '') ?? '0.0.0.0');
}
