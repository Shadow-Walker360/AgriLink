import { dec, toMoney, toQty } from './money';

describe('money helpers', () => {
  it('adds without floating-point error', () => {
    expect(dec('0.1').plus('0.2').toString()).toBe('0.3');
    expect(Number('0.1') + Number('0.2')).not.toBe(0.3); // the problem decimal arithmetic avoids
  });

  it('rounds half up to cents and always returns a string', () => {
    expect(toMoney('1.005')).toBe('1.01');
    expect(toMoney('2.5')).toBe('2.50');
    expect(toMoney(10)).toBe('10.00');
    expect(typeof toMoney('1')).toBe('string');
  });

  it('keeps three decimals for quantities', () => {
    expect(toQty('400')).toBe('400.000');
    expect(toQty('1.23456')).toBe('1.235');
  });

  it('handles very large amounts exactly', () => {
    expect(dec('999999999999.99').plus('0.01').toFixed(2)).toBe('1000000000000.00');
  });
});
