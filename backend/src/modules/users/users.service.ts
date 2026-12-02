import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { UpdateUserDto } from './dto/users.dto.js';

@Injectable()
export class UsersService {
  constructor(
    private readonly databaseService: DatabaseService,
  ) {}

  async getCurrentUser(userId: string) {
    const result = await this.databaseService.query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.profession,
              u.is_active, u.is_suspended, u.is_verified, u.email_verified,
              u.last_login_at, u.created_at, u.updated_at
       FROM identity.users u
       WHERE u.id = $1`,
      [userId],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    const user = result.rows[0];

    const rolesResult = await this.databaseService.query(
      `SELECT role FROM identity.user_roles WHERE user_id = $1`,
      [userId],
    );

    return {
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone,
      profession: user.profession,
      roles: rolesResult.rows.map((r: { role: string }) => r.role),
      isActive: user.is_active,
      isSuspended: user.is_suspended,
      isVerified: user.is_verified,
      emailVerified: user.email_verified,
      lastLoginAt: user.last_login_at,
      createdAt: user.created_at,
      updatedAt: user.updated_at,
    };
  }

  async getUserById(userId: string, requestingUserId: string, isAdmin: boolean) {
    if (userId !== requestingUserId && !isAdmin) {
      throw new ForbiddenException('You can only access your own profile');
    }

    return this.getCurrentUser(userId);
  }

  async updateUser(userId: string, dto: UpdateUserDto, requestingUserId: string, isAdmin: boolean) {
    if (userId !== requestingUserId && !isAdmin) {
      throw new ForbiddenException('You can only update your own profile');
    }

    const existing = await this.databaseService.query(
      `SELECT id FROM identity.users WHERE id = $1`,
      [userId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    const updateFields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (dto.firstName !== undefined) {
      updateFields.push(`first_name = $${paramIndex++}`);
      values.push(dto.firstName);
    }
    if (dto.lastName !== undefined) {
      updateFields.push(`last_name = $${paramIndex++}`);
      values.push(dto.lastName);
    }
    if (dto.phone !== undefined) {
      updateFields.push(`phone = $${paramIndex++}`);
      values.push(dto.phone);
    }
    if (dto.profession !== undefined) {
      updateFields.push(`profession = $${paramIndex++}`);
      values.push(dto.profession);
    }

    if (updateFields.length === 0) {
      return this.getCurrentUser(userId);
    }

    updateFields.push(`updated_at = NOW()`);
    values.push(userId);

    await this.databaseService.query(
      `UPDATE identity.users SET ${updateFields.join(', ')} WHERE id = $${paramIndex}`,
      values,
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [requestingUserId, 'USER_UPDATED', 'user', userId, JSON.stringify(dto)],
    );

    return this.getCurrentUser(userId);
  }

  async deleteUser(userId: string, password: string, requestingUserId: string) {
    if (userId !== requestingUserId) {
      throw new ForbiddenException('You can only delete your own account');
    }

    const userResult = await this.databaseService.query(
      `SELECT u.id, u.password_hash
       FROM identity.users u
       WHERE u.id = $1`,
      [userId],
    );

    if (userResult.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    const user = userResult.rows[0];

    const { compare } = await import('bcryptjs');
    const isValid = await compare(password, user.password_hash);
    if (!isValid) {
      throw new BadRequestException('Invalid password');
    }

    return this.databaseService.transaction(async (client) => {
      await client.query(
        `UPDATE identity.users
         SET email = NULL, password_hash = NULL, first_name = 'Anonymized', last_name = 'User',
             phone = NULL, profession = NULL, is_active = FALSE, is_suspended = TRUE,
             is_verified = FALSE, email_verified = FALSE, updated_at = NOW()
         WHERE id = $1`,
        [userId],
      );

      await client.query(
        `DELETE FROM identity.sessions WHERE user_id = $1`,
        [userId],
      );

      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [requestingUserId, 'USER_DELETED', 'user', userId, null],
      );

      return { message: 'Account has been deleted. Your personal data has been anonymized.' };
    });
  }

  async listUsers(page: number, limit: number, role?: string, isActive?: boolean) {
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (role) {
      conditions.push(`ur.role = $${paramIndex++}`);
      values.push(role);
    }

    if (isActive !== undefined) {
      conditions.push(`u.is_active = $${paramIndex++}`);
      values.push(isActive);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT DISTINCT u.id, u.email, u.first_name, u.last_name, u.is_active, u.is_suspended,
              u.is_verified, u.email_verified, u.created_at, u.updated_at
       FROM identity.users u
       LEFT JOIN identity.user_roles ur ON u.id = ur.user_id
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(DISTINCT u.id) as total
       FROM identity.users u
       LEFT JOIN identity.user_roles ur ON u.id = ur.user_id
       ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        email: row.email,
        firstName: row.first_name,
        lastName: row.last_name,
        isActive: row.is_active,
        isSuspended: row.is_suspended,
        isVerified: row.is_verified,
        emailVerified: row.email_verified,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async suspendUser(userId: string, reason: string, actorId: string) {
    if (userId === actorId) {
      throw new BadRequestException('You cannot suspend your own account');
    }

    const result = await this.databaseService.query(
      `UPDATE identity.users
       SET is_suspended = TRUE, updated_at = NOW()
       WHERE id = $1
       RETURNING id, email`,
      [userId],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    await this.databaseService.query(
      `DELETE FROM identity.sessions WHERE user_id = $1`,
      [userId],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [actorId, 'USER_SUSPENDED', 'user', userId, JSON.stringify({ reason })],
    );

    return { message: 'User has been suspended' };
  }

  async reactivateUser(userId: string, actorId: string) {
    const result = await this.databaseService.query(
      `UPDATE identity.users
       SET is_suspended = FALSE, updated_at = NOW()
       WHERE id = $1
       RETURNING id, email`,
      [userId],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [actorId, 'USER_REACTIVATED', 'user', userId, null],
    );

    return { message: 'User has been reactivated' };
  }

  async downloadMyData(userId: string) {
    // Gather all user data
    const [userResult, rolesResult, profilesResult, experiencesResult, userSkillsResult, sessionsResult, verificationsResult, twoFactorResult] = await Promise.all([
      this.databaseService.query(
        `SELECT id, email, first_name, last_name, phone, profession, is_active, is_suspended, is_verified, email_verified, last_login_at, password_changed_at, created_at, updated_at
         FROM identity.users WHERE id = $1`,
        [userId],
      ),
      this.databaseService.query(
        `SELECT role, created_at FROM identity.user_roles WHERE user_id = $1`,
        [userId],
      ),
      this.databaseService.query(
        `SELECT id, title, is_primary, created_at, updated_at FROM identity.profiles WHERE user_id = $1`,
        [userId],
      ),
      this.databaseService.query(
        `SELECT id, name, start_month, start_year, end_month, end_year, activity, created_at FROM identity.experiences WHERE user_id = $1`,
        [userId],
      ),
      this.databaseService.query(
        `SELECT us.id, us.skill_id, s.name as skill_name, s.category, us.context, us.created_at
         FROM identity.user_skills us
         JOIN identity.skills s ON us.skill_id = s.id
         WHERE us.user_id = $1`,
        [userId],
      ),
      this.databaseService.query(
        `SELECT id, expires_at, created_at, is_2fa_verified FROM identity.sessions WHERE user_id = $1`,
        [userId],
      ),
      this.databaseService.query(
        `SELECT id, status, document_type, decision_made_at, decision_reason, created_at, updated_at FROM identity.identity_verifications WHERE user_id = $1`,
        [userId],
      ),
      this.databaseService.query(
        `SELECT is_enabled, created_at, updated_at FROM identity.two_factor_secrets WHERE user_id = $1`,
        [userId],
      ),
    ]);

    const user = userResult.rows[0] || null;
    const roles = rolesResult.rows.map((r: { role: string }) => r.role);
    const profiles = profilesResult.rows;
    const experiences = experiencesResult.rows;
    const skills = userSkillsResult.rows;
    const sessions = sessionsResult.rows;
    const verifications = verificationsResult.rows;
    const twoFactor = twoFactorResult.rows[0] || null;

    return {
      exportedAt: new Date().toISOString(),
      user: user ? {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        phone: user.phone,
        profession: user.profession,
        isActive: user.is_active,
        isSuspended: user.is_suspended,
        isVerified: user.is_verified,
        emailVerified: user.email_verified,
        lastLoginAt: user.last_login_at,
        createdAt: user.created_at,
        updatedAt: user.updated_at,
      } : null,
      roles,
      profiles,
      experiences,
      skills,
      sessions,
      identityVerifications: verifications,
      twoFactorEnabled: twoFactor ? twoFactor.is_enabled : false,
    };
  }
}
