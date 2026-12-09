import { BadRequestException, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { conflict, isUniqueViolation } from '../common/errors';
import { normaliseKenyanPhone } from '../common/phone';
import { Env, ENV } from '../config/env';
import { DB, Database } from '../db/db.module';
import { refreshTokens, users } from '../db/schema';
import { LoginDto, RegisterDto } from './auth.dto';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

type UserRow = typeof users.$inferSelect;

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    fullName: u.fullName,
    phone: u.phone,
    email: u.email,
    role: u.role,
    verification: u.verification,
    county: u.county,
    subCounty: u.subCounty,
    createdAt: u.createdAt,
  };
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class AuthService {
  // Verified against when the account does not exist, so response time does not reveal which accounts are real.
  private decoyHash: Promise<string>;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {
    this.decoyHash = argon2.hash(randomBytes(16).toString('hex'), { type: argon2.argon2id });
  }

  async register(dto: RegisterDto, ip?: string) {
    const phone = normaliseKenyanPhone(dto.phone);
    if (!phone) throw new BadRequestException('Enter a valid Kenyan mobile number, for example 0712 345 678');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    try {
      const user = await this.db.transaction(async (tx) => {
        const [created] = await tx
          .insert(users)
          .values({
            fullName: dto.fullName,
            phone,
            email: dto.email?.toLowerCase(),
            passwordHash,
            role: dto.role,
            county: dto.county,
            subCounty: dto.subCounty,
          })
          .returning();
        await this.audit.record({ actorId: created.id, action: 'user.registered', entityType: 'user', entityId: created.id, ip }, tx);
        return created;
      });
      return { user: publicUser(user), ...(await this.issueTokens(user)) };
    } catch (err) {
      if (isUniqueViolation(err, 'users_phone_key')) throw conflict('That phone number already has an account. Sign in instead');
      if (isUniqueViolation(err, 'users_email_key')) throw conflict('That email already has an account. Sign in instead');
      throw err;
    }
  }

  async login(dto: LoginDto, ip?: string) {
    const identifier = dto.identifier.trim();
    const phone = normaliseKenyanPhone(identifier);
    const [user] = await this.db
      .select()
      .from(users)
      .where(phone ? eq(users.phone, phone) : sql`lower(${users.email}) = ${identifier.toLowerCase()}`)
      .limit(1);

    const invalid = new UnauthorizedException('Phone, email or password is incorrect');
    if (!user || !user.passwordHash) {
      await argon2.verify(await this.decoyHash, dto.password).catch(() => false);
      throw invalid;
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException('Too many failed attempts. Try again in a few minutes');
    }

    const ok = await argon2.verify(user.passwordHash, dto.password);
    if (!ok) {
      const failed = user.failedLogins + 1;
      const lock = failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
      await this.db
        .update(users)
        .set({ failedLogins: lock ? 0 : failed, lockedUntil: lock, updatedAt: new Date() })
        .where(eq(users.id, user.id));
      await this.audit.record({
        actorId: user.id,
        action: lock ? 'auth.locked' : 'auth.failed',
        entityType: 'user',
        entityId: user.id,
        ip,
      });
      throw invalid;
    }
    if (user.status !== 'ACTIVE') throw new ForbiddenException('This account is suspended. Contact support');

    await this.db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, user.id));
    await this.audit.record({ actorId: user.id, action: 'auth.login', entityType: 'user', entityId: user.id, ip });
    return { user: publicUser(user), ...(await this.issueTokens(user)) };
  }

  /** Rotates the refresh token. Presenting one that was already used revokes the whole session family. */
  async refresh(presented: string): Promise<TokenPair> {
    const tokenHash = sha256(presented);
    const notRecognised = () => new UnauthorizedException('Session not recognised. Sign in again');

    // Failures are returned, not thrown, from inside the transaction: throwing would roll back the revocation below.
    const outcome = await this.db.transaction(async (tx): Promise<TokenPair | 'unknown' | 'reused' | 'expired' | 'blocked'> => {
      const [row] = await tx.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, tokenHash)).for('update').limit(1);
      if (!row) return 'unknown';

      if (row.revokedAt) {
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
        await this.audit.record({ actorId: row.userId, action: 'auth.refresh_reuse', entityType: 'user', entityId: row.userId }, tx);
        return 'reused';
      }
      if (row.expiresAt < new Date()) return 'expired';

      const [user] = await tx.select().from(users).where(eq(users.id, row.userId)).limit(1);
      if (!user || user.status !== 'ACTIVE') return 'blocked';

      await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, row.id));
      return this.issueTokens(user, row.familyId, tx);
    });

    if (outcome === 'expired') throw new UnauthorizedException('Your session has expired. Sign in again');
    if (outcome === 'blocked') throw new UnauthorizedException('This account cannot sign in');
    if (outcome === 'unknown' || outcome === 'reused') throw notRecognised();
    return outcome;
  }

  async logout(presented: string): Promise<void> {
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, sha256(presented)))
      .limit(1);
    if (!row) return;
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
  }

  private async issueTokens(
    user: UserRow,
    familyId: string = randomUUID(),
    executor: Pick<Database, 'insert'> = this.db,
  ): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString('base64url');
    await executor.insert(refreshTokens).values({
      userId: user.id,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + this.env.refreshTtlDays * 86_400_000),
    });
    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role }, { expiresIn: this.env.accessTtlSeconds });
    return { accessToken, refreshToken, expiresIn: this.env.accessTtlSeconds };
  }
}
