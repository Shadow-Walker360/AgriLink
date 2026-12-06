export type Role = 'FARMER' | 'BUYER' | 'ADMIN';

export interface AuthUser {
  id: string;
  role: Role;
  fullName: string;
}

export interface AccessClaims {
  sub: string;
  role: Role;
}
