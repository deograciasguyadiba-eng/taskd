import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateExperienceDto, UpdateExperienceDto, AddSkillDto } from './dto/cv.dto.js';

@Injectable()
export class CvService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getExperiences(userId: string) {
    const result = await this.databaseService.query(
      `SELECT id, user_id, name, start_month, start_year, end_month, end_year, activity, created_at
       FROM identity.experiences
       WHERE user_id = $1
       ORDER BY start_year DESC, start_month DESC`,
      [userId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      startMonth: row.start_month,
      startYear: row.start_year,
      endMonth: row.end_month,
      endYear: row.end_year,
      activity: row.activity,
      createdAt: row.created_at,
    }));
  }

  async createExperience(userId: string, dto: CreateExperienceDto) {
    const result = await this.databaseService.query(
      `INSERT INTO identity.experiences (user_id, name, start_month, start_year, end_month, end_year, activity, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       RETURNING id, user_id, name, start_month, start_year, end_month, end_year, activity, created_at`,
      [userId, dto.name, dto.startMonth, dto.startYear, dto.endMonth ?? null, dto.endYear ?? null, dto.activity],
    );

    const exp = result.rows[0];

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'EXPERIENCE_CREATED', 'experience', exp.id, JSON.stringify({ name: dto.name })],
    );

    return {
      id: exp.id,
      name: exp.name,
      startMonth: exp.start_month,
      startYear: exp.start_year,
      endMonth: exp.end_month,
      endYear: exp.end_year,
      activity: exp.activity,
      createdAt: exp.created_at,
    };
  }

  async updateExperience(userId: string, experienceId: string, dto: UpdateExperienceDto) {
    const existing = await this.databaseService.query(
      `SELECT id, user_id FROM identity.experiences WHERE id = $1`,
      [experienceId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Experience not found');
    }

    if (existing.rows[0].user_id !== userId) {
      throw new ForbiddenException('You can only modify your own experiences');
    }

    const updateFields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (dto.name !== undefined) {
      updateFields.push(`name = $${paramIndex++}`);
      values.push(dto.name);
    }
    if (dto.startMonth !== undefined) {
      updateFields.push(`start_month = $${paramIndex++}`);
      values.push(dto.startMonth);
    }
    if (dto.startYear !== undefined) {
      updateFields.push(`start_year = $${paramIndex++}`);
      values.push(dto.startYear);
    }
    if (dto.endMonth !== undefined) {
      updateFields.push(`end_month = $${paramIndex++}`);
      values.push(dto.endMonth);
    }
    if (dto.endYear !== undefined) {
      updateFields.push(`end_year = $${paramIndex++}`);
      values.push(dto.endYear);
    }
    if (dto.activity !== undefined) {
      updateFields.push(`activity = $${paramIndex++}`);
      values.push(dto.activity);
    }

    if (updateFields.length === 0) {
      return this.getExperienceById(experienceId);
    }

    updateFields.push(`updated_at = NOW()`);
    values.push(experienceId);

    await this.databaseService.query(
      `UPDATE identity.experiences SET ${updateFields.join(', ')} WHERE id = $${paramIndex}`,
      values,
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'EXPERIENCE_UPDATED', 'experience', experienceId, JSON.stringify(dto)],
    );

    return this.getExperienceById(experienceId);
  }

  async deleteExperience(userId: string, experienceId: string) {
    const existing = await this.databaseService.query(
      `SELECT id, user_id FROM identity.experiences WHERE id = $1`,
      [experienceId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Experience not found');
    }

    if (existing.rows[0].user_id !== userId) {
      throw new ForbiddenException('You can only delete your own experiences');
    }

    await this.databaseService.query(
      `DELETE FROM identity.experiences WHERE id = $1`,
      [experienceId],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'EXPERIENCE_DELETED', 'experience', experienceId, null],
    );

    return { message: 'Experience deleted successfully' };
  }

  async getExperienceById(experienceId: string) {
    const result = await this.databaseService.query(
      `SELECT id, user_id, name, start_month, start_year, end_month, end_year, activity, created_at
       FROM identity.experiences
       WHERE id = $1`,
      [experienceId],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('Experience not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      startMonth: row.start_month,
      startYear: row.start_year,
      endMonth: row.end_month,
      endYear: row.end_year,
      activity: row.activity,
      createdAt: row.created_at,
    };
  }

  async getSkills(category?: string, isActive?: boolean) {
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (category) {
      conditions.push(`category = $${paramIndex++}`);
      values.push(category);
    }

    if (isActive !== undefined) {
      conditions.push(`is_active = $${paramIndex++}`);
      values.push(isActive);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT id, name, category, is_active, created_at
       FROM identity.skills
       ${whereClause}
       ORDER BY category, name`,
      values,
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      isActive: row.is_active,
      createdAt: row.created_at,
    }));
  }

  async addUserSkill(userId: string, dto: AddSkillDto) {
    // Check skill exists
    const skillResult = await this.databaseService.query(
      `SELECT id FROM identity.skills WHERE id = $1`,
      [dto.skillId],
    );

    if (skillResult.rows.length === 0) {
      throw new NotFoundException('Skill not found');
    }

    // Check not already assigned
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.user_skills WHERE user_id = $1 AND skill_id = $2`,
      [userId, dto.skillId],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('Skill already assigned to user');
    }

    const result = await this.databaseService.query(
      `INSERT INTO identity.user_skills (user_id, skill_id, context, created_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING id, user_id, skill_id, context`,
      [userId, dto.skillId, dto.context ?? null],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'SKILL_ADDED', 'user_skill', result.rows[0].id, JSON.stringify({ skillId: dto.skillId, context: dto.context })],
    );

    return {
      id: result.rows[0].id,
      skillId: result.rows[0].skill_id,
      context: result.rows[0].context,
    };
  }

  async removeUserSkill(userId: string, skillId: string) {
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.user_skills WHERE user_id = $1 AND skill_id = $2`,
      [userId, skillId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Skill not assigned to user');
    }

    await this.databaseService.query(
      `DELETE FROM identity.user_skills WHERE user_id = $1 AND skill_id = $2`,
      [userId, skillId],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'SKILL_REMOVED', 'user_skill', existing.rows[0].id, null],
    );

    return { message: 'Skill removed successfully' };
  }

  async getUserSkills(userId: string) {
    const result = await this.databaseService.query(
      `SELECT us.id, us.skill_id, s.name, s.category, us.context, us.created_at
       FROM identity.user_skills us
       JOIN identity.skills s ON us.skill_id = s.id
       WHERE us.user_id = $1
       ORDER BY s.category, s.name`,
      [userId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      skillId: row.skill_id,
      name: row.name,
      category: row.category,
      context: row.context,
      createdAt: row.created_at,
    }));
  }
}
