import { normaliseKenyanPhone } from './phone';

describe('normaliseKenyanPhone', () => {
  it.each([
    ['0712345678', '+254712345678'],
    ['0712 345 678', '+254712345678'],
    ['0712-345-678', '+254712345678'],
    ['254712345678', '+254712345678'],
    ['+254712345678', '+254712345678'],
    ['0112345678', '+254112345678'],
    ['(0722) 111.222', '+254722111222'],
  ])('turns %s into %s', (input, expected) => {
    expect(normaliseKenyanPhone(input)).toBe(expected);
  });

  it.each(['', '12345', '071234567', '07123456789', '+255712345678', '0212345678', 'phone', '+254 7123 4567 89'])('rejects %p', (input) => {
    expect(normaliseKenyanPhone(input)).toBeNull();
  });
});
