import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateTaskDto, UpdateTaskDto } from './dto/tasks.dto.js';

@Injectable()
export class TasksService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createTask(userId: string, dto: CreateTaskDto) {
    // Check offer exists and belongs to user
    const offerResult = await this.databaseService.query(
      `SELECT id, delegueur_id, status FROM offer.offers WHERE id = $1`,
      [dto.offerId],
    );

    if (offerResult.rows.length === 0) {
      throw new NotFoundException('Offer not found');
    }

    const offer = offerResult.rows[0];

    if (offer.delegueur_id !== userId) {
      throw new ForbiddenException('You can only create tasks for your own offers');
    }

    if (offer.status !== 'published') {
      throw new ConflictException('Can only create tasks for published offers');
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
        `INSERT INTO offer.tasks (offer_id, name, description, budget_min, budget_max, deadline, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'draft', NOW(), NOW())
         RETURNING id, offer_id, name, description, budget_min, budget_max, deadline, status, created_at, updated_at`,
        [dto.offerId, dto.name, dto.description, dto.budgetMin, dto.budgetMax, deadline],
      );

      const task = result.rows[0];

      // Link skills if provided
      if (dto.skills && dto.skills.length > 0) {
        for (const skillId of dto.skills) {
          await client.query(
            `INSERT INTO offer.task_skills (task_id, skill_id)
             SELECT $1, $2
             WHERE EXISTS (SELECT 1 FROM identity.skills WHERE id = $2 AND is_active = TRUE)`,
            [task.id, skillId],
          );
        }
      }

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'TASK_CREATED', 'task', task.id, JSON.stringify({ name: dto.name, offerId: dto.offerId })],
      );

      return {
        id: task.id,
        offerId: task.offer_id,
        name: task.name,
        description: task.description,
        budgetMin: task.budget_min,
        budgetMax: task.budget_max,
        deadline: task.deadline,
        status: task.status,
        createdAt: task.created_at,
        updatedAt: task.updated_at,
      };
    });
  }

  async getTasks(page: number, limit: number, filters?: { status?: string; offerId?: string; skillId?: string }) {
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (filters?.status) {
      conditions.push(`t.status = $${paramIndex++}`);
      values.push(filters.status);
    }

    if (filters?.offerId) {
      conditions.push(`t.offer_id = $${paramIndex++}`);
      values.push(filters.offerId);
    }

    if (filters?.skillId) {
      conditions.push(`EXISTS (SELECT 1 FROM offer.task_skills ts WHERE ts.task_id = t.id AND ts.skill_id = $${paramIndex++})`);
      values.push(filters.skillId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT t.id, t.offer_id, t.name, t.description, t.budget_min, t.budget_max,
              t.deadline, t.status, t.created_at, t.updated_at,
              o.title as offer_title, o.delegueur_id
       FROM offer.tasks t
       JOIN offer.offers o ON t.offer_id = o.id
       ${whereClause}
       ORDER BY t.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM offer.tasks t ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        offerId: row.offer_id,
        name: row.name,
        description: row.description,
        budgetMin: row.budget_min,
        budgetMax: row.budget_max,
        deadline: row.deadline,
        status: row.status,
        offerTitle: row.offer_title,
        delegueurId: row.delegueur_id,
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

  async getTaskById(id: string, userId?: string) {
    const result = await this.databaseService.query(
      `SELECT t.id, t.offer_id, t.name, t.description, t.budget_min, t.budget_max,
              t.deadline, t.status, t.created_at, t.updated_at,
              o.title as offer_title, o.delegueur_id
       FROM offer.tasks t
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE t.id = $1`,
      [id],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      offerId: row.offer_id,
      name: row.name,
      description: row.description,
      budgetMin: row.budget_min,
      budgetMax: row.budget_max,
      deadline: row.deadline,
      status: row.status,
      offerTitle: row.offer_title,
      delegueurId: row.delegueur_id,
      isOwner: userId ? userId === row.delegueur_id : false,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async getTaskSkills(taskId: string) {
    const result = await this.databaseService.query(
      `SELECT s.id, s.name, s.category
       FROM identity.skills s
       JOIN offer.task_skills ts ON s.id = ts.skill_id
       WHERE ts.task_id = $1
       ORDER BY s.category, s.name`,
      [taskId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      category: row.category,
    }));
  }

  async updateTask(id: string, userId: string, dto: UpdateTaskDto) {
    const existing = await this.databaseService.query(
      `SELECT t.delegueur_id, t.status FROM offer.tasks t
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE t.id = $1`,
      [id],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    const task = existing.rows[0];

    if (task.delegueur_id !== userId) {
      throw new ForbiddenException('You can only modify your own tasks');
    }

    if (task.status !== 'draft') {
      throw new ConflictException('Cannot modify a non-draft task');
    }

    const updateFields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (dto.name !== undefined) {
      updateFields.push(`name = $${paramIndex++}`);
      values.push(dto.name);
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
    if (dto.status !== undefined) {
      updateFields.push(`status = $${paramIndex++}`);
      values.push(dto.status);
    }

    if (updateFields.length === 0) {
      return this.getTaskById(id, userId);
    }

    updateFields.push(`updated_at = NOW()`);
    values.push(id);

    await this.databaseService.query(
      `UPDATE offer.tasks SET ${updateFields.join(', ')} WHERE id = $${paramIndex}`,
      values,
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'TASK_UPDATED', 'task', id, JSON.stringify(dto)],
    );

    return this.getTaskById(id, userId);
  }

  async deleteTask(id: string, userId: string) {
    const existing = await this.databaseService.query(
      `SELECT t.delegueur_id, t.status FROM offer.tasks t
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE t.id = $1`,
      [id],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    if (existing.rows[0].delegueur_id !== userId) {
      throw new ForbiddenException('You can only delete your own tasks');
    }

    if (existing.rows[0].status !== 'draft') {
      throw new ConflictException('Cannot delete a non-draft task');
    }

    await this.databaseService.query(
      `DELETE FROM offer.tasks WHERE id = $1`,
      [id],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'TASK_DELETED', 'task', id, null],
    );

    return { message: 'Task deleted successfully' };
  }

  async publishTask(id: string, userId: string) {
    const existing = await this.databaseService.query(
      `SELECT t.delegueur_id, t.status FROM offer.tasks t
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE t.id = $1`,
      [id],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    if (existing.rows[0].delegueur_id !== userId) {
      throw new ForbiddenException('You can only publish your own tasks');
    }

    if (existing.rows[0].status !== 'draft') {
      throw new ConflictException('Only draft tasks can be published');
    }

    await this.databaseService.query(
      `UPDATE offer.tasks SET status = 'published', updated_at = NOW() WHERE id = $1`,
      [id],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'TASK_PUBLISHED', 'task', id, null],
    );

    return { message: 'Task published successfully' };
  }
}
