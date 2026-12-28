import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { prisma, Prisma, type User } from '@revn/db';
import { UsersService } from '../users/users.service';
import { MailerService } from '../mail/mailer.service';
import { lockTenant } from '../members/members.service';
import { generateOpaqueToken, hashToken } from '../../../common/opaque-token';
import { withReason } from '../../../common/reason';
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

/** Returns how many live tokens the session had. */
async function revokeSession(tx: Prisma.TransactionClient, sessionId: string): Promise<number> {
  const { count } = await tx.refreshToken.updateMany({
    where: { sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count;
}

const sessionEnded = () =>
  new UnauthorizedException(withReason('identity.sessionEnded', 'Session expired or invalid.'));
const resetLinkInvalid = () =>
  new UnauthorizedException(
    withReason('identity.resetLinkInvalid', 'This reset link is invalid or has expired.'),
  );
const INVITATION_INVALID = withReason(
  'identity.invitationInvalid',
  'This invitation is invalid or has expired.',
);
const signInInstead = () =>
  new ConflictException(
    withReason(
      'identity.accountExistsSignIn',
      'An account with this email already exists. Sign in instead.',
    ),
  );

/** The email was free a moment ago: a double click, or two invitations accepted together. */
const isEmailTaken = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Checked when there is no account, so that refusing one takes as long as a wrong password. */
  private readonly nobodysHash = argon2.hash(generateOpaqueToken());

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
    const accountExists = () =>
      new ConflictException(
        withReason('identity.accountExists', 'An account with this email already exists.'),
      );
    if (await this.usersService.findByEmail(email)) throw accountExists();

    const passwordHash = await argon2.hash(password);
    const user = await this.usersService
      .create({ email, passwordHash, name })
      .catch((error: unknown) => {
        throw isEmailTaken(error) ? accountExists() : error;
      });
    const tokens = await this.issueTokens(user);
    return { user, tokens };
  }

  async signIn(email: string, password: string): Promise<{ user: User; tokens: IssuedTokens }> {
    const user = await this.usersService.findByEmail(email);
    // Same error, after the same work, for "no such user" and "wrong
    // password" — don't disclose account existence (PRD §7.1: denial
    // responses stay generic).
    const passwordValid = await argon2.verify(
      user?.passwordHash ?? (await this.nobodysHash),
      password,
    );
    if (!user || user.status !== 'ACTIVE' || !passwordValid) {
      throw new UnauthorizedException(
        withReason('identity.wrongCredentials', 'Invalid email or password.'),
      );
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
   * became, only for a minute and only while the session still has a live
   * token, so signing out or resetting the password is final.
   *
   * After that minute an old token is most likely a copy, and there is no
   * telling which of the two holders is the owner, so the session ends for
   * both. An owner who loses that way only has to sign in again.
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

          const { sessionId, revokedAt } = token;
          const inGrace =
            revokedAt !== null &&
            Date.now() - revokedAt.getTime() <= REFRESH_ROTATION_GRACE_SECONDS * 1000;
          if (inGrace) {
            const live = await tx.refreshToken.findFirst({
              where: { sessionId, revokedAt: null },
              select: { id: true },
            });
            if (!live) return null;
          } else {
            const ended = await revokeSession(tx, sessionId);
            if (revokedAt) {
              if (ended > 0) {
                this.logger.warn(
                  `A replaced refresh token was used again, so its session was ended: user=${user.id} session=${sessionId}`,
                );
              }
              return null;
            }
          }
          if (user.status !== 'ACTIVE') return null;

          const { tokens, record } = await this.buildTokens(user, sessionId);
          await tx.refreshToken.create({ data: record });
          return { user, tokens };
        })
      : null;

    if (!session) throw sessionEnded();
    return session;
  }

  async signOut(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) return;
    const tokenHash = hashToken(rawRefreshToken);
    const presented = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!presented) return;

    await prisma.$transaction(async (tx) => {
      await lockSessions(tx, presented.userId);
      // Every tab's copy, not only the token this one held.
      await revokeSession(tx, presented.sessionId);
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
      throw resetLinkInvalid();
    }

    const passwordHash = await argon2.hash(newPassword);

    await prisma.$transaction(async (tx) => {
      await lockSessions(tx, stored.userId);
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: stored.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (count === 0) {
        throw resetLinkInvalid();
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
      throw new NotFoundException(INVITATION_INVALID);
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
      throw new UnauthorizedException(INVITATION_INVALID);
    }

    const existingUser = await this.usersService.findByEmail(invitation.email);
    if (existingUser) {
      throw signInInstead();
    }

    const passwordHash = await argon2.hash(password);

    const accept = async (tx: Prisma.TransactionClient) => {
      await lockTenant(tx, invitation.tenantId);
      const { count } = await tx.invitation.updateMany({
        where: { id: invitation.id, status: 'PENDING' },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });
      if (count === 0) {
        const { status } = await tx.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
        if (status === 'ACCEPTED') throw signInInstead();
        throw new UnauthorizedException(INVITATION_INVALID);
      }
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
      return createdUser;
    };
    const user = await prisma.$transaction(accept).catch((error: unknown) => {
      throw isEmailTaken(error) ? signInInstead() : error;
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
    const { tokens, record } = await this.buildTokens(user, randomUUID());
    await prisma.refreshToken.create({ data: record });
    return tokens;
  }

  private async buildTokens(user: User, sessionId: string) {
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
        sessionId,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      },
    };
  }
}
