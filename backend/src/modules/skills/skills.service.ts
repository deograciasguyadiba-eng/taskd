import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateSkillDto, UpdateSkillDto } from './dto/skills.dto.js';

@Injectable()
export class SkillsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getSkills(page: number, limit: number, category?: string, isActive?: boolean) {
    const offset = (page - 1) * limit;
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
       ORDER BY category, name
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM identity.skills ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        name: row.name,
        category: row.category,
        isActive: row.is_active,
        createdAt: row.created_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getSkillById(id: string) {
    const result = await this.databaseService.query(
      `SELECT id, name, category, is_active, created_at
       FROM identity.skills
       WHERE id = $1`,
      [id],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('Skill not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      isActive: row.is_active,
      createdAt: row.created_at,
    };
  }

  async createSkill(dto: CreateSkillDto) {
    // Check if skill name already exists
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.skills WHERE name = $1`,
      [dto.name],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('Skill already exists');
    }

    const result = await this.databaseService.query(
      `INSERT INTO identity.skills (name, category, is_active, created_at)
       VALUES ($1, $2, TRUE, NOW())
       RETURNING id, name, category, is_active, created_at`,
      [dto.name, dto.category],
    );

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      isActive: row.is_active,
      createdAt: row.created_at,
    };
  }

  async updateSkill(id: string, dto: UpdateSkillDto) {
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.skills WHERE id = $1`,
      [id],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Skill not found');
    }

    const updateFields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (dto.name !== undefined) {
      updateFields.push(`name = $${paramIndex++}`);
      values.push(dto.name);
    }
    if (dto.category !== undefined) {
      updateFields.push(`category = $${paramIndex++}`);
      values.push(dto.category);
    }
    if (dto.isActive !== undefined) {
      updateFields.push(`is_active = $${paramIndex++}`);
      values.push(dto.isActive);
    }

    if (updateFields.length === 0) {
      return this.getSkillById(id);
    }

    values.push(id);

    await this.databaseService.query(
      `UPDATE identity.skills SET ${updateFields.join(', ')} WHERE id = $${paramIndex}`,
      values,
    );

    return this.getSkillById(id);
  }

  async deleteSkill(id: string) {
    // Check if skill is used by any user
    const used = await this.databaseService.query(
      `SELECT id FROM identity.user_skills WHERE skill_id = $1 LIMIT 1`,
      [id],
    );

    if (used.rows.length > 0) {
      throw new ConflictException('Cannot delete skill that is assigned to users');
    }

    await this.databaseService.query(
      `DELETE FROM identity.skills WHERE id = $1`,
      [id],
    );

    return { message: 'Skill deleted successfully' };
  }

  async getCategories() {
    const result = await this.databaseService.query(
      `SELECT DISTINCT category FROM identity.skills ORDER BY category`,
    );

    return result.rows.map((r: { category: string }) => r.category);
  }
}
