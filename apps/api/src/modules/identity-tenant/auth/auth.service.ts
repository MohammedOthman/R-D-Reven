import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { prisma, type Prisma, type User } from '@revn/db';
import { UsersService } from '../users/users.service';
import { MailerService } from '../mail/mailer.service';
import { generateOpaqueToken, hashToken } from '../../../common/opaque-token';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  PASSWORD_RESET_TTL_SECONDS,
  REFRESH_ROTATION_GRACE_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
} from './auth.constants';
import type { JwtPayload } from './jwt-payload.type';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

/**
 * Refresh, sign-out and password reset take turns per user. Without it, a
 * refresh that commits while a reset is revoking sessions adds one the reset
 * never sees, and a stolen session outlives the new password.
 */
async function lockSessions(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly mailerService: MailerService,
  ) {}

  async signUp(
    email: string,
    password: string,
    name: string,
  ): Promise<{ user: User; tokens: IssuedTokens }> {
    const existing = await this.usersService.findByEmail(email);
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }

    const passwordHash = await argon2.hash(password);
    const user = await this.usersService.create({ email, passwordHash, name });
    const tokens = await this.issueTokens(user);
    return { user, tokens };
  }

  async signIn(email: string, password: string): Promise<{ user: User; tokens: IssuedTokens }> {
    const user = await this.usersService.findByEmail(email);
    // Same error for "no such user" and "wrong password" — don't disclose
    // account existence (PRD §7.1: denial responses stay generic).
    const invalidCredentials = () => new UnauthorizedException('Invalid email or password.');

    if (!user) {
      throw invalidCredentials();
    }
    if (user.status !== 'ACTIVE') {
      throw invalidCredentials();
    }

    const passwordValid = await argon2.verify(user.passwordHash, password);
    if (!passwordValid) {
      throw invalidCredentials();
    }

    const tokens = await this.issueTokens(user);
    return { user, tokens };
  }

  /**
   * Rotates the refresh token — the presented one is revoked whether or not
   * the rotation succeeds.
   *
   * Tabs share one cookie, so several can present the same token in the same
   * instant. The first rotates it. The others get a sibling of the token it
   * became, as long as that one is still live and only for a few seconds.
   *
   * A rotation stamps every token it issues with a `createdAt` equal to the
   * old token's `revokedAt`. That pair is the only link between generations:
   * sign-out follows it to end the whole session, not one tab's copy.
   */
  async refresh(rawRefreshToken: string): Promise<{ user: User; tokens: IssuedTokens }> {
    const tokenHash = hashToken(rawRefreshToken);
    const presented = await prisma.refreshToken.findUnique({ where: { tokenHash } });

    const session = presented
      ? await prisma.$transaction(async (tx) => {
          await lockSessions(tx, presented.userId);
          const token = await tx.refreshToken.findUnique({ where: { id: presented.id } });
          const user = await tx.user.findUnique({ where: { id: presented.userId } });
          if (!token || !user || token.expiresAt < new Date()) return null;

          let issuedAt = token.revokedAt;
          if (issuedAt) {
            const elapsed = Date.now() - issuedAt.getTime();
            if (elapsed > REFRESH_ROTATION_GRACE_SECONDS * 1000) return null;
            const successor = await tx.refreshToken.findFirst({
              where: { userId: user.id, createdAt: issuedAt, revokedAt: null },
              select: { id: true },
            });
            if (!successor) return null;
          } else {
            issuedAt = new Date();
            await tx.refreshToken.updateMany({
              where: { userId: user.id, createdAt: token.createdAt, revokedAt: null },
              data: { revokedAt: issuedAt },
            });
          }
          if (user.status !== 'ACTIVE') return null;

          const { tokens, record } = await this.buildTokens(user, issuedAt);
          await tx.refreshToken.create({ data: record });
          return { user, tokens };
        })
      : null;

    if (!session) {
      throw new UnauthorizedException('Session expired or invalid.');
    }
    return session;
  }

  async signOut(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) return;
    const tokenHash = hashToken(rawRefreshToken);
    const presented = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!presented) return;

    await prisma.$transaction(async (tx) => {
      await lockSessions(tx, presented.userId);
      const token = await tx.refreshToken.findUnique({ where: { id: presented.id } });
      if (!token) return;
      // The token's own generation, and the next one if another tab has just
      // renewed it: revoking a single row would leave their copies alive.
      const generations = [token.createdAt, ...(token.revokedAt ? [token.revokedAt] : [])];
      await tx.refreshToken.updateMany({
        where: { userId: token.userId, createdAt: { in: generations }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  /** Always succeeds from the caller's point of view — doesn't reveal whether the email is registered. */
  async requestPasswordReset(email: string, resetUrlBase: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (!user) return;

    const rawToken = generateOpaqueToken();
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_SECONDS * 1000),
      },
    });

    this.mailerService.sendPasswordResetEmail(user.email, `${resetUrlBase}?token=${rawToken}`);
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = hashToken(rawToken);
    const stored = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });

    if (!stored || stored.usedAt || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('This reset link is invalid or has expired.');
    }

    const passwordHash = await argon2.hash(newPassword);

    await prisma.$transaction(async (tx) => {
      await lockSessions(tx, stored.userId);
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: stored.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (count === 0) {
        throw new UnauthorizedException('This reset link is invalid or has expired.');
      }
      // Earlier links stop working too: whoever holds an older email must not
      // be able to take the account back.
      await tx.passwordResetToken.updateMany({
        where: { userId: stored.userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.user.update({ where: { id: stored.userId }, data: { passwordHash } });
      // Resetting a password revokes every existing session — a stolen
      // session shouldn't survive the owner regaining control of the account.
      await tx.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  /** For the accept-invite page to show "you've been invited to X as Y" before asking for a password. */
  async getInvitationPreview(
    rawToken: string,
  ): Promise<{ email: string; tenantName: string; role: string }> {
    const tokenHash = hashToken(rawToken);
    const invitation = await prisma.invitation.findUnique({
      where: { tokenHash },
      include: { tenant: { select: { name: true } } },
    });

    if (!invitation || invitation.status !== 'PENDING' || invitation.expiresAt < new Date()) {
      throw new NotFoundException('This invitation is invalid or has expired.');
    }

    return { email: invitation.email, tenantName: invitation.tenant.name, role: invitation.role };
  }

  /**
   * ADM-02's invite path, for the one case this phase supports: the invited
   * email has no existing account. Creating the user, the membership (with
   * the role the invitation specified) and marking the invitation accepted
   * happen in one transaction — there's no valid state where one succeeds
   * without the others.
   */
  async acceptInvitation(
    rawToken: string,
    name: string,
    password: string,
  ): Promise<{ user: User; tokens: IssuedTokens }> {
    const tokenHash = hashToken(rawToken);
    const invitation = await prisma.invitation.findUnique({ where: { tokenHash } });

    if (!invitation || invitation.status !== 'PENDING' || invitation.expiresAt < new Date()) {
      throw new UnauthorizedException('This invitation is invalid or has expired.');
    }

    const existingUser = await this.usersService.findByEmail(invitation.email);
    if (existingUser) {
      throw new ConflictException('An account with this email already exists. Sign in instead.');
    }

    const passwordHash = await argon2.hash(password);

    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: { email: invitation.email, passwordHash, name },
      });
      await tx.membership.create({
        data: {
          tenantId: invitation.tenantId,
          userId: createdUser.id,
          role: invitation.role,
          status: 'ACTIVE',
        },
      });
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });
      return createdUser;
    });

    await recordAuditEvent(invitation.tenantId, {
      actorId: user.id,
      action: 'invitation_accepted',
      objectType: 'Invitation',
      objectId: invitation.id,
      after: { userId: user.id, role: invitation.role },
    });

    const tokens = await this.issueTokens(user);
    return { user, tokens };
  }

  /** Opens a session for an already-authenticated user (pilot mode's shared account). */
  startSession(user: User): Promise<IssuedTokens> {
    return this.issueTokens(user);
  }

  private async issueTokens(user: User): Promise<IssuedTokens> {
    const { tokens, record } = await this.buildTokens(user, new Date());
    await prisma.refreshToken.create({ data: record });
    return tokens;
  }

  private async buildTokens(user: User, createdAt: Date) {
    const payload: JwtPayload = { sub: user.id, email: user.email };
    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    });

    const rawRefreshToken = generateOpaqueToken();
    const tokens: IssuedTokens = { accessToken, refreshToken: rawRefreshToken };
    return {
      tokens,
      record: {
        userId: user.id,
        tokenHash: hashToken(rawRefreshToken),
        createdAt,
        expiresAt: new Date(createdAt.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      },
    };
  }
}
