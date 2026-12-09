import type { Rational } from './types';

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

function check(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Rational overflow');
  return value;
}

export function rat(n: number, d = 1): Rational {
  if (d <= 0 || n < 0) throw new RangeError('Rational must be nonnegative with positive denominator');
  const g = gcd(n, d);
  return { n: check(n / g), d: check(d / g) };
}

export const ZERO: Rational = { n: 0, d: 1 };

export function add(a: Rational, b: Rational): Rational {
  return rat(check(a.n * b.d + b.n * a.d), check(a.d * b.d));
}

export function mul(a: Rational, b: Rational): Rational {
  return rat(check(a.n * b.n), check(a.d * b.d));
}

export function toNumber(a: Rational): number {
  return a.n / a.d;
}

export function equals(a: Rational, b: Rational): boolean {
  return a.n === b.n && a.d === b.d;
}

/** nl-BE display: up to three decimals, decimal comma, and a flag when rounding was needed. */
export function formatRational(a: Rational): { text: string; approx: boolean } {
  const value = toNumber(a);
  const rounded = Math.round(value * 1000) / 1000;
  const approx = Math.abs(rounded - value) > 1e-12;
  return {
    text: rounded.toLocaleString('nl-BE', { maximumFractionDigits: 3 }),
    approx,
  };
}
