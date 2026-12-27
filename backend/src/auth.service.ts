import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IsEmail, IsString, Length, MaxLength, isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { PrismaService } from './prisma.service';
import { matches } from './password';
import { settings } from './config';
import type { AuthIdentity, LoginResponse } from '../../shared/api-contracts';

export const sessionSeconds = 900;

export class LoginDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(1, 256) password!: string;
}

@Injectable()
export class AuthService {
  private readonly companyId = settings().companyId;
  constructor(private db: PrismaService, private jwt: JwtService) {}

  async login({ email, password }: LoginDto): Promise<LoginResponse> {
    const user = await this.db.user.findUnique({
      where: { companyId_email: { companyId: this.companyId, email: email.toLowerCase() } },
      select: { id: true, passwordHash: true, roleId: true }
    });
    if (!(await matches(password, user?.passwordHash)) || !user?.roleId) {
      await this.db.securityEvent.create({ data: { companyId: this.companyId, action: 'LOGIN_REJECTED' } });
      throw new UnauthorizedException();
    }
    const id = randomUUID();
    const issuedAt = Math.floor(Date.now() / 1000);
    const accessToken = this.jwt.sign({ sub: user.id, companyId: this.companyId, jti: id, iat: issuedAt });
    await this.db.$transaction(async tx => {
      await tx.authSession.create({ data: { id, companyId: this.companyId, userId: user.id,
        expiresAt: new Date((issuedAt + sessionSeconds) * 1000) } });
      await tx.securityEvent.create({ data: { companyId: this.companyId, actorId: user.id, action: 'LOGIN_SUCCEEDED' } });
    });
    return { accessToken };
  }

  private claims(header?: string) {
    const token = /^Bearer (\S+)$/.exec(header ?? '')?.[1];
    if (!token) throw new UnauthorizedException();
    let claims: { sub: string; companyId: string; exp: number; jti: string };
    try { claims = this.jwt.verify(token); }
    catch { throw new UnauthorizedException(); }
    if (!isUUID(claims.sub) || !isUUID(claims.jti) || !Number.isSafeInteger(claims.exp) || claims.companyId !== this.companyId)
      throw new UnauthorizedException();
    return claims;
  }

  async identity(header?: string): Promise<AuthIdentity> {
    const claims = this.claims(header);
    const user = await this.db.user.findFirst({
      where: { id: claims.sub, companyId: this.companyId, passwordHash: { not: null },
        sessions: { some: { id: claims.jti, revokedAt: null, expiresAt: { gt: new Date() } } } },
      select: { id: true, email: true, companyId: true, company: { select: { name: true } },
        role: { select: { id: true, name: true } } }
    });
    if (!user?.role) throw new UnauthorizedException();
    return { ...user, role: user.role };
  }

  async logout(header?: string) {
    const { jti, sub } = this.claims(header);
    const now = new Date();
    await this.db.$transaction(async tx => {
      const { count } = await tx.authSession.updateMany({ where: { id: jti, companyId: this.companyId,
        userId: sub, revokedAt: null }, data: { revokedAt: now } });
      if (count) await tx.securityEvent.create({ data: { companyId: this.companyId, actorId: sub, action: 'SESSION_REVOKED' } });
    });
  }
}
