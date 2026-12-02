import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { CreateProfileDto, UpdateProfileDto } from './dto/profiles.dto.js';

const MAX_PROFILES_PER_USER = 5;

@Injectable()
export class ProfilesService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getProfiles(userId: string) {
    const result = await this.databaseService.query(
      `SELECT id, user_id, title, is_primary, created_at, updated_at
       FROM identity.profiles
       WHERE user_id = $1
       ORDER BY is_primary DESC, created_at DESC`,
      [userId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      title: row.title,
      isPrimary: row.is_primary,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async createProfile(userId: string, dto: CreateProfileDto) {
    // Check max profiles
    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as count FROM identity.profiles WHERE user_id = $1`,
      [userId],
    );

    if (parseInt(countResult.rows[0].count, 10) >= MAX_PROFILES_PER_USER) {
      throw new ConflictException(`Maximum ${MAX_PROFILES_PER_USER} profiles allowed per user`);
    }

    // If setting as primary, unset any existing primary
    if (dto.isPrimary) {
      await this.databaseService.query(
        `UPDATE identity.profiles SET is_primary = FALSE WHERE user_id = $1 AND is_primary = TRUE`,
        [userId],
      );
    }

    const result = await this.databaseService.query(
      `INSERT INTO identity.profiles (user_id, title, is_primary, created_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       RETURNING id, user_id, title, is_primary, created_at, updated_at`,
      [userId, dto.title, dto.isPrimary ?? false],
    );

    const profile = result.rows[0];

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'PROFILE_CREATED', 'profile', profile.id, JSON.stringify({ title: dto.title, isPrimary: dto.isPrimary })],
    );

    return {
      id: profile.id,
      title: profile.title,
      isPrimary: profile.is_primary,
      createdAt: profile.created_at,
      updatedAt: profile.updated_at,
    };
  }

  async updateProfile(userId: string, profileId: string, dto: UpdateProfileDto) {
    // Check profile exists and belongs to user
    const existing = await this.databaseService.query(
      `SELECT id, user_id, is_primary FROM identity.profiles WHERE id = $1`,
      [profileId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Profile not found');
    }

    const profile = existing.rows[0];
    if (profile.user_id !== userId) {
      throw new ForbiddenException('You can only modify your own profiles');
    }

    // If setting as primary, unset any existing primary
    if (dto.isPrimary === true) {
      await this.databaseService.query(
        `UPDATE identity.profiles SET is_primary = FALSE WHERE user_id = $1 AND is_primary = TRUE AND id != $2`,
        [userId, profileId],
      );
    }

    const updateFields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (dto.title !== undefined) {
      updateFields.push(`title = $${paramIndex++}`);
      values.push(dto.title);
    }
    if (dto.isPrimary !== undefined) {
      updateFields.push(`is_primary = $${paramIndex++}`);
      values.push(dto.isPrimary);
    }

    if (updateFields.length === 0) {
      return this.getProfileById(profileId);
    }

    updateFields.push(`updated_at = NOW()`);
    values.push(profileId);

    await this.databaseService.query(
      `UPDATE identity.profiles SET ${updateFields.join(', ')} WHERE id = $${paramIndex}`,
      values,
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'PROFILE_UPDATED', 'profile', profileId, JSON.stringify(dto)],
    );

    return this.getProfileById(profileId);
  }

  async deleteProfile(userId: string, profileId: string) {
    const existing = await this.databaseService.query(
      `SELECT id, user_id FROM identity.profiles WHERE id = $1`,
      [profileId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Profile not found');
    }

    const profile = existing.rows[0];
    if (profile.user_id !== userId) {
      throw new ForbiddenException('You can only delete your own profiles');
    }

    await this.databaseService.query(
      `DELETE FROM identity.profiles WHERE id = $1`,
      [profileId],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'PROFILE_DELETED', 'profile', profileId, null],
    );

    return { message: 'Profile deleted successfully' };
  }

  async getProfileById(profileId: string) {
    const result = await this.databaseService.query(
      `SELECT id, user_id, title, is_primary, created_at, updated_at
       FROM identity.profiles
       WHERE id = $1`,
      [profileId],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('Profile not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      title: row.title,
      isPrimary: row.is_primary,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
