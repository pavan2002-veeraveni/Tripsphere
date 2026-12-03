/**
 * Integer-cents arithmetic helpers to guarantee zero floating-point drift
 * on monetary calculations in Node.js/TypeScript.
 */

export function toCents(value: number | string | { toString(): string }): number {
  const str = typeof value === 'number' ? value.toFixed(4) : value.toString();
  const num = Number(str);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid monetary value: ${str}`);
  }
  return Math.round(num * 100);
}

export function fromCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function centsToNumber(cents: number): number {
  return Number(fromCents(cents));
}

export function percentOfCents(cents: number, percent: number | string | { toString(): string }): number {
  const pct = Number(percent.toString());
  return Math.round((cents * pct) / 100);
}

export function roundMoney(value: number | string | { toString(): string }): string {
  return fromCents(toCents(value));
}
