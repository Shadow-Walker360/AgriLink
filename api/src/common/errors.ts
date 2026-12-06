import { ConflictException } from '@nestjs/common';

/** True when a Postgres error is a unique-constraint violation, optionally for one named constraint. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = findPgError(err);
  return !!e && e.code === '23505' && (!constraint || e.constraint === constraint);
}

export function isCheckViolation(err: unknown, constraint?: string): boolean {
  const e = findPgError(err);
  return !!e && e.code === '23514' && (!constraint || e.constraint === constraint);
}

function findPgError(err: unknown): { code?: string; constraint?: string } | null {
  let current: any = err;
  for (let i = 0; i < 4 && current; i++) {
    if (typeof current.code === 'string' && current.code.length === 5) return current;
    current = current.cause;
  }
  return null;
}

export function conflict(message: string): ConflictException {
  return new ConflictException(message);
}
