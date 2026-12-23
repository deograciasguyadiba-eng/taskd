import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  NotFoundException,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseService } from '../../database/database.service.js';
import { ConfigService } from '../../config/config.service.js';
import { TwoFactorService } from '../../two-factor/two-factor.service.js';
import type {
  RegisterDto,
  LoginDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyEmailDto,
  ChangePasswordDto,
} from './dto/auth.dto.js';
import {
  RegisterSchema,
  LoginSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  VerifyEmailSchema,
  ChangePasswordSchema,
} from './dto/auth.dto.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly twoFactorService: TwoFactorService,
  ) {}

  async register(dto: RegisterDto) {
    const saltRounds = this.configService.getBcryptSaltRounds();

    // Check if email already exists
    const existingUser = await this.databaseService.query(
      'SELECT id FROM identity.users WHERE email = $1',
      [dto.email],
    );

    if (existingUser.rows.length > 0) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    return this.databaseService.transaction(async (client) => {
      // Create user
      const userResult = await client.query(
        `INSERT INTO identity.users (email, password_hash, first_name, last_name, phone, profession, is_active, is_suspended, is_verified, email_verified, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
         RETURNING id, email, first_name, last_name, is_active, is_suspended, is_verified, email_verified, created_at`,
        [dto.email, passwordHash, dto.firstName, dto.lastName, dto.phone ?? null, dto.profession ?? null, true, false, false, false],
      );

      const user = userResult.rows[0];

      // Assign default role (DELEGUER)
      await client.query(
        `INSERT INTO identity.user_roles (user_id, role, created_at)
         VALUES ($1, $2, NOW())`,
        [user.id, 'DELEGUER'],
      );

      // Create email verification token
      const verifyToken = randomBytes(32).toString('hex');
      const verifyTokenHash = await bcrypt.hash(verifyToken, saltRounds);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

      await client.query(
        `INSERT INTO identity.email_verifications (user_id, token_hash, expires_at, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [user.id, verifyTokenHash, expiresAt],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [user.id, 'USER_REGISTERED', 'user', user.id, JSON.stringify({ email: dto.email })],
      );

      return {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        emailVerificationToken: verifyToken, // Only returned once
      };
    });
  }
  async login(dto: LoginDto, ipAddress: string) {
    const saltRounds = this.configService.getBcryptSaltRounds();

    // Check for blocked account (too many failed attempts)
    const recentFailures = await this.databaseService.query(
      `SELECT COUNT(*) as count FROM identity.login_attempts
       WHERE email = $1 AND success = FALSE AND created_at > NOW() - INTERVAL '15 minutes'`,
      [dto.email],
    );

    if (parseInt(recentFailures.rows[0].count, 10) >= 5) {
      throw new UnauthorizedException('Account temporarily locked due to too many failed login attempts. Please try again later.');
    }

    // Find user by email
    const userResult = await this.databaseService.query(
      `SELECT u.id, u.email, u.password_hash, u.first_name, u.last_name, u.is_active, u.is_suspended, u.is_verified, u.email_verified
       FROM identity.users u
       WHERE u.email = $1`,
      [dto.email],
    );

    if (userResult.rows.length === 0) {
      // Log failed attempt for non-existent user too (anti-enumeration)
      await this.databaseService.query(
        `INSERT INTO identity.login_attempts (email, ip_address, success, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [dto.email, ipAddress, false],
      );
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = userResult.rows[0];

    if (user.is_suspended) {
      await this.databaseService.query(
        `INSERT INTO identity.login_attempts (email, ip_address, success, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [dto.email, ipAddress, false],
      );
      throw new UnauthorizedException('Account is suspended. Please contact support.');
    }

    if (!user.is_active) {
      await this.databaseService.query(
        `INSERT INTO identity.login_attempts (email, ip_address, success, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [dto.email, ipAddress, false],
      );
      throw new UnauthorizedException('Account is inactive. Please contact support.');
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(dto.password, user.password_hash);

    if (!isPasswordValid) {
      await this.databaseService.query(
        `INSERT INTO identity.login_attempts (email, ip_address, success, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [dto.email, ipAddress, false],
      );
      throw new UnauthorizedException('Invalid email or password');
    }

    // Log successful login
    await this.databaseService.query(
      `INSERT INTO identity.login_attempts (email, ip_address, success, created_at)
       VALUES ($1, $2, $3, NOW())`,
      [dto.email, ipAddress, true],
    );

    // Get user roles
    const rolesResult = await this.databaseService.query(
      `SELECT role FROM identity.user_roles WHERE user_id = $1`,
      [user.id],
    );
    const roles = rolesResult.rows.map((r: { role: string }) => r.role);

    // Check if 2FA is enabled
    const twoFactorEnabled = await this.twoFactorService.is2FAEnabled(user.id);

    // Create session
    const sessionToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(sessionToken).digest('hex');

    let expiresAt: Date;
    let is2faVerified: boolean;

    if (twoFactorEnabled) {
      // 2FA required: short-lived session (5 minutes), not verified yet
      expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      is2faVerified = false;
    } else {
      expiresAt = new Date(Date.now() + this.configService.getSessionMaxAge());
      is2faVerified = true;
    }

    const sessionResult = await this.databaseService.query(
      `INSERT INTO identity.sessions (user_id, token_hash, expires_at, is_2fa_verified, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING id, expires_at`,
      [user.id, tokenHash, expiresAt, is2faVerified],
    );

    // Update last login
    await this.databaseService.query(
      `UPDATE identity.users SET last_login_at = NOW() WHERE id = $1`,
      [user.id],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [user.id, 'USER_LOGIN', 'user', user.id, JSON.stringify({ ipAddress, twoFactorRequired: twoFactorEnabled })],
    );

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        roles,
        isVerified: user.is_verified,
        emailVerified: user.email_verified,
      },
      sessionToken,
      expiresAt: sessionResult.rows[0].expires_at,
      requires2FA: twoFactorEnabled,
      sessionId: sessionResult.rows[0].id,
    };
  }

  async verify2faLogin(sessionId: string, dto: { code: string }) {
    // Find the session
    const sessionResult = await this.databaseService.query(
      `SELECT s.id, s.user_id, s.token_hash, s.expires_at, s.is_2fa_verified
       FROM identity.sessions s
       WHERE s.id = $1 AND s.expires_at > NOW()`,
      [sessionId],
    );

    if (sessionResult.rows.length === 0) {
      throw new UnauthorizedException('Session not found or expired');
    }

    const session = sessionResult.rows[0];

    if (session.is_2fa_verified) {
      throw new ConflictException('2FA already verified');
    }

    // Check if 2FA is actually enabled for this user
    const twoFactorEnabled = await this.twoFactorService.is2FAEnabled(session.user_id);
    if (!twoFactorEnabled) {
      throw new ConflictException('2FA is not enabled for this user');
    }

    // Verify 2FA code
    const codeValid = await this.twoFactorService.verify2FACode(session.user_id, dto);
    if (!codeValid) {
      throw new BadRequestException('Invalid verification code');
    }

    // Rotate the temporary pre-2FA credential into a fresh authenticated token.
    const sessionToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(sessionToken).digest('hex');
    const expiresAt = new Date(Date.now() + this.configService.getSessionMaxAge());
    await this.databaseService.query(
      `UPDATE identity.sessions SET token_hash = $1, is_2fa_verified = TRUE, expires_at = $2 WHERE id = $3`,
      [tokenHash, expiresAt, sessionId],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [session.user_id, '2FA_LOGIN_VERIFIED', 'user', session.user_id, null],
    );

    return {
      sessionToken,
      expiresAt,
    };
  }

  async logout(sessionToken: string) {
    const tokenHash = createHash('sha256').update(sessionToken).digest('hex');

    await this.databaseService.query(
      `DELETE FROM identity.sessions WHERE token_hash = $1`,
      [tokenHash],
    );
  }

  async getSession(sessionToken: string) {
    const tokenHash = createHash('sha256').update(sessionToken).digest('hex');

    const result = await this.databaseService.query(
      `SELECT s.id, s.user_id, s.expires_at, u.email, u.first_name, u.last_name, u.is_active, u.is_suspended, u.is_verified, u.email_verified
       FROM identity.sessions s
       JOIN identity.users u ON s.user_id = u.id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
      [tokenHash],
    );

    if (result.rows.length === 0) {
      return null;
    }

    const session = result.rows[0];

    const rolesResult = await this.databaseService.query(
      `SELECT role FROM identity.user_roles WHERE user_id = $1`,
      [session.user_id],
    );

    return {
      sessionId: session.id,
      userId: session.user_id,
      email: session.email,
      firstName: session.first_name,
      lastName: session.last_name,
      roles: rolesResult.rows.map((r: { role: string }) => r.role),
      isActive: session.is_active,
      isSuspended: session.is_suspended,
      isVerified: session.is_verified,
      emailVerified: session.email_verified,
      expiresAt: session.expires_at,
    };
  }

  async revokeSession(sessionToken: string) {
    const tokenHash = createHash('sha256').update(sessionToken).digest('hex');

    await this.databaseService.query(
      `DELETE FROM identity.sessions WHERE token_hash = $1`,
      [tokenHash],
    );
  }

  async revokeAllSessionsExcept(userId: string, currentToken: string | null) {
    if (currentToken) {
      const tokenHash = createHash('sha256').update(currentToken).digest('hex');
      await this.databaseService.query(
        `DELETE FROM identity.sessions WHERE user_id = $1 AND token_hash != $2`,
        [userId, tokenHash],
      );
    } else {
      await this.databaseService.query(
        `DELETE FROM identity.sessions WHERE user_id = $1`,
        [userId],
      );
    }
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const saltRounds = this.configService.getBcryptSaltRounds();

    // Find user
    const userResult = await this.databaseService.query(
      `SELECT id FROM identity.users WHERE email = $1 AND is_active = TRUE`,
      [dto.email],
    );

    if (userResult.rows.length === 0) {
      // Anti-enumeration: return success even if email doesn't exist
      return { message: 'If an account exists for this email, a reset link has been sent.' };
    }

    const user = userResult.rows[0];

    // Check rate limit (max 3 per hour)
    const recentRequests = await this.databaseService.query(
      `SELECT COUNT(*) as count FROM identity.password_resets
       WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
      [user.id],
    );

    if (parseInt(recentRequests.rows[0].count, 10) >= 3) {
      throw new BadRequestException('Too many password reset requests. Please try again later.');
    }

    // Invalidate existing reset tokens for this user
    await this.databaseService.query(
      `UPDATE identity.password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`,
      [user.id],
    );

    // Create reset token
    const resetToken = randomBytes(32).toString('hex');
    const tokenHash = await bcrypt.hash(resetToken, saltRounds);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await this.databaseService.query(
      `INSERT INTO identity.password_resets (user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, NOW())`,
      [user.id, tokenHash, expiresAt],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [user.id, 'PASSWORD_RESET_REQUESTED', 'user', user.id, JSON.stringify({ email: dto.email })],
    );

    return { message: 'If an account exists for this email, a reset link has been sent.' };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const saltRounds = this.configService.getBcryptSaltRounds();

    // Find all valid unused reset tokens
    const resetResult = await this.databaseService.query(
      `SELECT pr.id, pr.user_id, pr.token_hash, pr.expires_at, pr.used_at
       FROM identity.password_resets pr
       WHERE pr.expires_at > NOW() AND pr.used_at IS NULL`,
    );

    if (resetResult.rows.length === 0) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    // Compare token against each stored hash to find the matching user
    let matchingReset: { id: string; user_id: string } | null = null;
    for (const row of resetResult.rows) {
      const isValid = await bcrypt.compare(dto.token, row.token_hash);
      if (isValid) {
        matchingReset = { id: row.id, user_id: row.user_id };
        break;
      }
    }

    if (!matchingReset) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const reset = matchingReset;

    // Update password and invalidate all sessions
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    return this.databaseService.transaction(async (client) => {
      await client.query(
        `UPDATE identity.users SET password_hash = $1, password_changed_at = NOW(), updated_at = NOW() WHERE id = $2`,
        [passwordHash, reset.user_id],
      );

      // Mark reset token as used
      await client.query(
        `UPDATE identity.password_resets SET used_at = NOW() WHERE id = $1`,
        [reset.id],
      );

      // Invalidate all sessions (force re-login)
      await client.query(
        `DELETE FROM identity.sessions WHERE user_id = $1`,
        [reset.user_id],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [reset.user_id, 'PASSWORD_RESET_COMPLETED', 'user', reset.user_id, null],
      );

      return { message: 'Password has been reset successfully. All sessions have been invalidated.' };
    });
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const saltRounds = this.configService.getBcryptSaltRounds();

    // Find all valid unused verification tokens
    const verifyResult = await this.databaseService.query(
      `SELECT ev.id, ev.user_id, ev.token_hash, ev.expires_at, ev.used_at
       FROM identity.email_verifications ev
       WHERE ev.expires_at > NOW() AND ev.used_at IS NULL`,
    );

    if (verifyResult.rows.length === 0) {
      throw new BadRequestException('Invalid or expired verification token');
    }

    // Compare token against each stored hash to find the matching user
    let matchingVerification: { id: string; user_id: string } | null = null;
    for (const row of verifyResult.rows) {
      const isValid = await bcrypt.compare(dto.token, row.token_hash);
      if (isValid) {
        matchingVerification = { id: row.id, user_id: row.user_id };
        break;
      }
    }

    if (!matchingVerification) {
      throw new BadRequestException('Invalid or expired verification token');
    }

    const verification = matchingVerification;

    return this.databaseService.transaction(async (client) => {
      // Mark email as verified
      await client.query(
        `UPDATE identity.users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1`,
        [verification.user_id],
      );

      // Mark token as used
      await client.query(
        `UPDATE identity.email_verifications SET used_at = NOW() WHERE id = $1`,
        [verification.id],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [verification.user_id, 'EMAIL_VERIFIED', 'user', verification.user_id, null],
      );

      return { message: 'Email has been verified successfully.' };
    });
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const saltRounds = this.configService.getBcryptSaltRounds();

    // Get current password hash
    const userResult = await this.databaseService.query(
      `SELECT password_hash FROM identity.users WHERE id = $1`,
      [userId],
    );

    if (userResult.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    const user = userResult.rows[0];

    // Verify old password
    const { compare } = await import('bcryptjs');
    const isValid = await compare(dto.oldPassword, user.password_hash);
    if (!isValid) {
      throw new BadRequestException('Ancien mot de passe incorrect');
    }

    // Check new password is different from old
    const isSame = await compare(dto.newPassword, user.password_hash);
    if (isSame) {
      throw new BadRequestException('Le nouveau mot de passe doit être différent de l\'ancien');
    }

    // Hash new password
    const newPasswordHash = await bcrypt.hash(dto.newPassword, saltRounds);

    return this.databaseService.transaction(async (client) => {
      await client.query(
        `UPDATE identity.users SET password_hash = $1, password_changed_at = NOW(), updated_at = NOW() WHERE id = $2`,
        [newPasswordHash, userId],
      );

      // Invalidate all sessions except current (force re-login on other devices)
      // Note: current session token is not known here, so we invalidate all
      // The user will need to log in again with the new password
      await client.query(
        `DELETE FROM identity.sessions WHERE user_id = $1`,
        [userId],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'PASSWORD_CHANGED', 'user', userId, null],
      );

      return { message: 'Mot de passe changé avec succès. Toutes les sessions ont été invalidées.' };
    });
  }
}
