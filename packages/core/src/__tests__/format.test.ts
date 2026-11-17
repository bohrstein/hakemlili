import { describe, expect, it } from 'vitest';
import { formatMoney, formatNumber, formatPercent, minorUnitDigits } from '../format';

describe('formatNumber', () => {
  it('uses a dot for thousands and a comma for decimals in Turkish', () => {
    expect(formatNumber(1250.5, 'tr')).toBe('1.250,5');
    expect(formatNumber(2500, 'tr')).toBe('2.500');
  });

  it('uses the opposite in English', () => {
    expect(formatNumber(1250.5, 'en')).toBe('1,250.5');
  });

  it('keeps two decimals at most unless told otherwise', () => {
    expect(formatNumber(3.14159, 'tr')).toBe('3,14');
    expect(formatNumber(3.14159, 'tr', { maximumFractionDigits: 0 })).toBe('3');
    expect(formatNumber(3, 'tr', { minimumFractionDigits: 1 })).toBe('3,0');
  });
});

describe('formatPercent', () => {
  it('writes the sign first in Turkish and last in English', () => {
    expect(formatPercent(0.42, 'tr')).toBe('%42');
    expect(formatPercent(0.42, 'en')).toBe('42%');
  });

  it('shows as many decimals as asked', () => {
    expect(formatPercent(0.425, 'tr', 1)).toBe('%42,5');
    expect(formatPercent(1, 'tr')).toBe('%100');
    expect(formatPercent(0, 'tr')).toBe('%0');
  });
});

describe('formatMoney', () => {
  it('reads minor units: 125000 kuruş is 1.250 lira', () => {
    expect(formatMoney(125000, 'TRY', 'tr')).toBe('₺1.250,00');
    // English has no symbol for the lira: the code, then a no-break space so the two never wrap apart.
    expect(formatMoney(125000, 'TRY', 'en')).toBe('TRY\u00a01,250.00');
    expect(formatMoney(9900, 'USD', 'en')).toBe('$99.00');
    expect(formatMoney(9900, 'USD', 'tr')).toBe('$99,00');
  });

  it('keeps amounts under one unit and negative amounts right', () => {
    expect(formatMoney(5, 'TRY', 'tr')).toBe('₺0,05');
    expect(formatMoney(0, 'TRY', 'tr')).toBe('₺0,00');
    expect(formatMoney(-5, 'TRY', 'tr')).toBe('-₺0,05');
    expect(formatMoney(-125000, 'TRY', 'tr')).toBe('-₺1.250,00');
  });

  it('does not lose a kuruş on an amount too large for floating point', () => {
    // 9007199254740991 / 100 as a float prints ...409,90.
    expect(formatMoney(9007199254740991, 'TRY', 'tr')).toBe('₺90.071.992.547.409,91');
  });

  it('follows the currency, not a fixed two digits', () => {
    expect(minorUnitDigits('TRY')).toBe(2);
    expect(minorUnitDigits('JPY')).toBe(0);
    expect(formatMoney(500, 'JPY', 'en')).toBe('¥500');
  });

  it('refuses anything that is not a whole number of minor units', () => {
    for (const value of [12.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(() => formatMoney(value, 'TRY', 'tr')).toThrow(RangeError);
    }
  });

  it('refuses an unknown currency code', () => {
    expect(() => formatMoney(100, 'xx', 'tr')).toThrow(RangeError);
  });
});
