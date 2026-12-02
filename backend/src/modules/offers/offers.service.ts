import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateOfferDto, UpdateOfferDto } from './dto/offers.dto.js';

@Injectable()
export class OffersService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createOffer(userId: string, dto: CreateOfferDto) {
    // Check user is not suspended
    const userResult = await this.databaseService.query(
      `SELECT is_suspended FROM identity.users WHERE id = $1`,
      [userId],
    );

    if (userResult.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    if (userResult.rows[0].is_suspended) {
      throw new ForbiddenException('Account is suspended');
    }

    // Validate budget
    if (dto.budgetMax <= dto.budgetMin) {
      throw new BadRequestException('Budget max must be greater than budget min');
    }

    // Validate deadline is in the future
    const deadline = new Date(dto.deadline);
    if (deadline <= new Date()) {
      throw new BadRequestException('Deadline must be in the future');
    }

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO offer.offers (delegueur_id, title, description, budget_min, budget_max, deadline, visibility, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', NOW(), NOW())
         RETURNING id, delegueur_id, title, description, budget_min, budget_max, deadline, visibility, status, created_at, updated_at`,
        [userId, dto.title, dto.description, dto.budgetMin, dto.budgetMax, deadline, dto.visibility],
      );

      const offer = result.rows[0];

      // Link skills if provided
      if (dto.skills && dto.skills.length > 0) {
        for (const skillId of dto.skills) {
          await client.query(
            `INSERT INTO offer.task_skills (task_id, skill_id)
             SELECT $1, $2
             WHERE EXISTS (SELECT 1 FROM identity.skills WHERE id = $2 AND is_active = TRUE)`,
            [offer.id, skillId],
          );
        }
      }

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'OFFER_CREATED', 'offer', offer.id, JSON.stringify({ title: dto.title })],
      );

      return {
        id: offer.id,
        title: offer.title,
        description: offer.description,
        budgetMin: offer.budget_min,
        budgetMax: offer.budget_max,
        deadline: offer.deadline,
        visibility: offer.visibility,
        status: offer.status,
        createdAt: offer.created_at,
        updatedAt: offer.updated_at,
      };
    });
  }

  async getOffers(page: number, limit: number, filters?: { status?: string; visibility?: string; delegueurId?: string }) {
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (filters?.status) {
      conditions.push(`status = $${paramIndex++}`);
      values.push(filters.status);
    }

    if (filters?.visibility) {
      conditions.push(`visibility = $${paramIndex++}`);
      values.push(filters.visibility);
    }

    if (filters?.delegueurId) {
      conditions.push(`delegueur_id = $${paramIndex++}`);
      values.push(filters.delegueurId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT o.id, o.delegueur_id, o.title, o.description, o.budget_min, o.budget_max,
              o.deadline, o.visibility, o.status, o.created_at, o.updated_at,
              u.email, u.first_name, u.last_name
       FROM offer.offers o
       JOIN identity.users u ON o.delegueur_id = u.id
       ${whereClause}
       ORDER BY o.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM offer.offers o ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        delegueurId: row.delegueur_id,
        title: row.title,
        description: row.description,
        budgetMin: row.budget_min,
        budgetMax: row.budget_max,
        deadline: row.deadline,
        visibility: row.visibility,
        status: row.status,
        delegueur: {
          email: row.email,
          firstName: row.first_name,
          lastName: row.last_name,
        },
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

  async getOfferById(id: string, userId?: string) {
    const result = await this.databaseService.query(
      `SELECT o.id, o.delegueur_id, o.title, o.description, o.budget_min, o.budget_max,
              o.deadline, o.visibility, o.status, o.created_at, o.updated_at,
              u.email, u.first_name, u.last_name
       FROM offer.offers o
       JOIN identity.users u ON o.delegueur_id = u.id
       WHERE o.id = $1`,
      [id],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('Offer not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      delegueurId: row.delegueur_id,
      title: row.title,
      description: row.description,
      budgetMin: row.budget_min,
      budgetMax: row.budget_max,
      deadline: row.deadline,
      visibility: row.visibility,
      status: row.status,
      delegueur: {
        email: row.email,
        firstName: row.first_name,
        lastName: row.last_name,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isOwner: userId ? userId === row.delegueur_id : false,
    };
  }

  async updateOffer(id: string, userId: string, dto: UpdateOfferDto) {
    const existing = await this.databaseService.query(
      `SELECT delegueur_id, status FROM offer.offers WHERE id = $1`,
      [id],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Offer not found');
    }

    const offer = existing.rows[0];

    if (offer.delegueur_id !== userId) {
      throw new ForbiddenException('You can only modify your own offers');
    }

    // Cannot modify published/assigned offers except status
    if (offer.status !== 'draft' && dto.status === undefined) {
      throw new ConflictException('Cannot modify a non-draft offer');
    }

    const updateFields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (dto.title !== undefined) {
      updateFields.push(`title = $${paramIndex++}`);
      values.push(dto.title);
    }
    if (dto.description !== undefined) {
      updateFields.push(`description = $${paramIndex++}`);
      values.push(dto.description);
    }
    if (dto.budgetMin !== undefined) {
      updateFields.push(`budget_min = $${paramIndex++}`);
      values.push(dto.budgetMin);
    }
    if (dto.budgetMax !== undefined) {
      updateFields.push(`budget_max = $${paramIndex++}`);
      values.push(dto.budgetMax);
    }
    if (dto.deadline !== undefined) {
      const deadline = new Date(dto.deadline);
      if (deadline <= new Date()) {
        throw new BadRequestException('Deadline must be in the future');
      }
      updateFields.push(`deadline = $${paramIndex++}`);
      values.push(deadline);
    }
    if (dto.visibility !== undefined) {
      updateFields.push(`visibility = $${paramIndex++}`);
      values.push(dto.visibility);
    }
    if (dto.status !== undefined) {
      updateFields.push(`status = $${paramIndex++}`);
      values.push(dto.status);
    }

    if (updateFields.length === 0) {
      return this.getOfferById(id, userId);
    }

    updateFields.push(`updated_at = NOW()`);
    values.push(id);

    await this.databaseService.query(
      `UPDATE offer.offers SET ${updateFields.join(', ')} WHERE id = $${paramIndex}`,
      values,
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'OFFER_UPDATED', 'offer', id, JSON.stringify(dto)],
    );

    return this.getOfferById(id, userId);
  }

  async deleteOffer(id: string, userId: string) {
    const existing = await this.databaseService.query(
      `SELECT delegueur_id, status FROM offer.offers WHERE id = $1`,
      [id],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Offer not found');
    }

    if (existing.rows[0].delegueur_id !== userId) {
      throw new ForbiddenException('You can only delete your own offers');
    }

    if (existing.rows[0].status !== 'draft') {
      throw new ConflictException('Cannot delete a non-draft offer');
    }

    await this.databaseService.query(
      `DELETE FROM offer.offers WHERE id = $1`,
      [id],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'OFFER_DELETED', 'offer', id, null],
    );

    return { message: 'Offer deleted successfully' };
  }

  async publishOffer(id: string, userId: string) {
    const existing = await this.databaseService.query(
      `SELECT delegueur_id, status FROM offer.offers WHERE id = $1`,
      [id],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Offer not found');
    }

    if (existing.rows[0].delegueur_id !== userId) {
      throw new ForbiddenException('You can only publish your own offers');
    }

    if (existing.rows[0].status !== 'draft') {
      throw new ConflictException('Only draft offers can be published');
    }

    await this.databaseService.query(
      `UPDATE offer.offers SET status = 'published', updated_at = NOW() WHERE id = $1`,
      [id],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'OFFER_PUBLISHED', 'offer', id, null],
    );

    return { message: 'Offer published successfully' };
  }
}
