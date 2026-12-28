import { describe, expect, it } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { AttemptLimiter } from '../src/common/attempt-limiter';
import { clientAddress } from '../src/common/client-address';
import { AuthLimits } from '../src/modules/identity-tenant/auth/auth-limits.service';

describe('AttemptLimiter', () => {
  const limit = (key: string, max = 2) => ({ key, max, windowMs: 10_000 });

  it('refuses once a limit is used up, and lets go when the window ends', () => {
    let now = 0;
    const limiter = new AttemptLimiter(10, () => now);
    expect([limiter.take([limit('a')]), limiter.take([limit('a')])]).toEqual([0, 0]);
    now = 4_000;
    expect(limiter.take([limit('a')])).toBe(6);
    now = 10_000;
    expect(limiter.take([limit('a')])).toBe(0);
  });

  it('counts a refused attempt against nothing', () => {
    const limiter = new AttemptLimiter(10, () => 0);
    limiter.take([limit('tight', 1), limit('wide', 2)]);
    for (let i = 0; i < 5; i++) limiter.take([limit('tight', 1), limit('wide', 2)]);
    expect(limiter.take([limit('wide', 2)])).toBe(0);
  });

  it('never holds more than its share of memory, and drops expired entries first', () => {
    let now = 0;
    const limiter = new AttemptLimiter(3, () => now);
    limiter.take([{ ...limit('short'), windowMs: 1 }]);
    limiter.take([limit('kept', 1)]);
    limiter.take([limit('b')]);
    now = 5;
    limiter.take([limit('c')]);
    expect(limiter.size).toBe(3);
    expect(limiter.take([limit('kept', 1)])).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) limiter.take([limit(`more-${i}`)]);
    expect(limiter.size).toBe(3);
  });
});

describe('AuthLimits.signIn', () => {
  const wrong = () => Promise.reject(new UnauthorizedException());
  const right = () => Promise.resolve('in');

  it('stops guesses at one account spread over many addresses', async () => {
    const limits = new AuthLimits();
    for (let i = 0; i < 50; i++) {
      await expect(limits.signIn('A@b.co', `203.0.113.${i}`, wrong)).rejects.toMatchObject({
        status: 401,
      });
    }
    await expect(limits.signIn('a@b.co', '198.51.100.1', right)).rejects.toMatchObject({
      status: 429,
    });
  });

  it('does not count successes, so a shared address stays open', async () => {
    const limits = new AuthLimits();
    for (let i = 0; i < 400; i++) await limits.signIn(`${i % 60}@b.co`, '203.0.113.1', right);
    for (let i = 0; i < 1000; i++) {
      await limits.signIn(`${i}@c.co`, '203.0.113.1', wrong).catch(() => undefined);
    }
    await expect(limits.signIn('new@b.co', '203.0.113.1', right)).rejects.toMatchObject({
      status: 429,
    });
  });

  it('does not count our own failures', async () => {
    const limits = new AuthLimits();
    const broken = () => Promise.reject(new Error('database is down'));
    for (let i = 0; i < 20; i++) {
      await expect(limits.signIn('a@b.co', '203.0.113.1', broken)).rejects.toThrow('database');
    }
    await expect(limits.signIn('a@b.co', '203.0.113.1', right)).resolves.toBe('in');
  });
});

describe('clientAddress', () => {
  it.each([
    [
      'takes the last public address, not what the caller claims',
      '1.1.1.1, 203.0.113.9',
      '203.0.113.9',
    ],
    ['skips the private hops after it', '1.1.1.1, 203.0.113.9, 10.0.0.4, 127.0.0.1', '203.0.113.9'],
    [
      'skips carrier-grade and IPv6 private hops',
      '203.0.113.9, 100.64.1.1, fd00::1, ::1',
      '203.0.113.9',
    ],
    ['reads an address with a port', '203.0.113.9:51234', '203.0.113.9'],
    ['reads an IPv4 address written as IPv6', '::ffff:203.0.113.9', '203.0.113.9'],
    ['treats one IPv6 network as one caller', '[2001:db8:1:2:aaaa::1]:443', '2001:db8:1:2::/64'],
    ['expands a shortened IPv6 address', '2001:db8::5', '2001:db8:0:0::/64'],
    ['ignores nonsense', 'unknown, <script>, 203.0.113.9, _hidden', '203.0.113.9'],
  ])('%s', (_name, header, expected) => {
    expect(clientAddress(header, '127.0.0.1')).toBe(expected);
  });

  it('falls back to the socket when nothing public was forwarded', () => {
    expect(clientAddress(undefined, '::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(clientAddress('10.0.0.1', '192.168.1.5')).toBe('192.168.1.5');
    expect(clientAddress(['10.0.0.1', '203.0.113.9'], undefined)).toBe('203.0.113.9');
    expect(clientAddress('', undefined)).toBe('0.0.0.0');
  });
});

describe('AuthLimits.mayRequestReset', () => {
  it('cannot be used to flush out what other limits remember', async () => {
    const limits = new AuthLimits();
    const wrong = () => Promise.reject(new UnauthorizedException());
    for (let i = 0; i < 10; i++) {
      await limits.signIn('a@b.co', '203.0.113.1', wrong).catch(() => undefined);
    }
    const sent = Array.from({ length: 60_000 }, (_, i) =>
      limits.mayRequestReset(`${i}@made-up.co`, '203.0.113.1'),
    ).filter(Boolean);
    expect(sent).toHaveLength(100);
    await expect(limits.signIn('a@b.co', '203.0.113.1', wrong)).rejects.toMatchObject({
      status: 429,
    });
  });
});
