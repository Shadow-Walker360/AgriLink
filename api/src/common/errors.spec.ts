import { isCheckViolation, isUniqueViolation } from './errors';

describe('database error helpers', () => {
  it('recognises a unique violation, directly or wrapped as a cause', () => {
    expect(isUniqueViolation({ code: '23505', constraint: 'users_phone_key' })).toBe(true);
    expect(isUniqueViolation({ message: 'Failed query', cause: { code: '23505', constraint: 'users_phone_key' } })).toBe(true);
    expect(isUniqueViolation({ cause: { cause: { code: '23505' } } })).toBe(true);
  });

  it('can be limited to one named constraint', () => {
    const err = { code: '23505', constraint: 'users_phone_key' };
    expect(isUniqueViolation(err, 'users_phone_key')).toBe(true);
    expect(isUniqueViolation(err, 'users_email_key')).toBe(false);
  });

  it('does not confuse other errors with unique or check violations', () => {
    expect(isUniqueViolation(new Error('boom'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation({ code: '23514' })).toBe(false);
    expect(isCheckViolation({ code: '23514', constraint: 'listings_no_oversell' }, 'listings_no_oversell')).toBe(true);
    expect(isCheckViolation({ code: '23505' })).toBe(false);
  });
});
