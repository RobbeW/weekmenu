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

const FRACTIONS: [number, number, string][] = [
  [1, 8, '⅛'], [1, 4, '¼'], [1, 3, '⅓'], [3, 8, '⅜'], [1, 2, '½'], [5, 8, '⅝'], [2, 3, '⅔'], [3, 4, '¾'], [7, 8, '⅞'],
];

const nl = (value: number, digits: number) => value.toLocaleString('nl-BE', { maximumFractionDigits: digits });

/** Spoons and counts: whole numbers and kitchen fractions (1⅓). Anything else gets one decimal and an approximation flag. */
export function formatRational(a: Rational): { text: string; approx: boolean } {
  const whole = Math.floor(a.n / a.d);
  const rest = a.n - whole * a.d;
  if (rest === 0) return { text: nl(whole, 0), approx: false };
  const fraction = FRACTIONS.find(([n, d]) => rest * d === n * a.d);
  if (fraction) return { text: `${whole ? nl(whole, 0) : ''}${fraction[2]}`, approx: false };
  const value = toNumber(a);
  return { text: nl(value, value < 0.1 ? 2 : 1), approx: true };
}

/** Grams and millilitres: whole numbers from 10 up, one decimal below. The stored total stays exact. */
export function formatMetric(a: Rational): { text: string; approx: boolean } {
  const value = toNumber(a);
  const scale = value >= 10 ? 1 : 10;
  const rounded = Math.round(value * scale) / scale;
  return { text: nl(rounded, 1), approx: Math.abs(rounded - value) > 1e-12 };
}
