import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import { DB, Database } from '../db/db.module';
import { users } from '../db/schema';
import { AccessClaims, AuthUser, Role } from './auth.types';

const PUBLIC_KEY = 'isPublic';
const ROLES_KEY = 'roles';

/** Marks a route as open to unauthenticated callers. Everything else requires a valid access token. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Sign in to continue');

    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(header.slice(7));
    } catch {
      throw new UnauthorizedException('Your session has expired. Sign in again');
    }

    // Checked on every request so a suspension takes effect immediately.
    const [user] = await this.db
      .select({ id: users.id, role: users.role, fullName: users.fullName, status: users.status })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException('This account cannot sign in');

    request.user = { id: user.id, role: user.role, fullName: user.fullName } satisfies AuthUser;

    const required = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (required && !required.includes(user.role)) throw new ForbiddenException('You do not have access to this');
    return true;
  }
}
