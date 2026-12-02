import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { UpdateMissionStatusDto } from './dto/missions.dto.js';

@Injectable()
export class MissionsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createMission(taskId: string, collaboratorId: string, delegueurId: string) {
    // Check task exists and is assigned
    const taskResult = await this.databaseService.query(
      `SELECT t.id, t.offer_id, t.status FROM offer.tasks t WHERE t.id = $1`,
      [taskId],
    );

    if (taskResult.rows.length === 0) {
      throw new NotFoundException('Task not found');
    }

    const task = taskResult.rows[0];

    if (task.status !== 'assigned') {
      throw new ConflictException('Task must be in assigned status to create a mission');
    }

    // Check mission doesn't already exist
    const existing = await this.databaseService.query(
      `SELECT id FROM execution.missions WHERE task_id = $1`,
      [taskId],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('Mission already exists for this task');
    }

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO execution.missions (task_id, collaborator_id, status, started_at, created_at, updated_at)
         VALUES ($1, $2, 'in_progress', NOW(), NOW(), NOW())
         RETURNING id, task_id, collaborator_id, status, started_at, delivered_at, validated_at, closed_at, created_at, updated_at`,
        [taskId, collaboratorId],
      );

      const mission = result.rows[0];

      // Update task status to completed
      await client.query(
        `UPDATE offer.tasks SET status = 'completed', updated_at = NOW() WHERE id = $1`,
        [taskId],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [delegueurId, 'MISSION_CREATED', 'mission', mission.id, JSON.stringify({ taskId, collaboratorId })],
      );

      return {
        id: mission.id,
        taskId: mission.task_id,
        collaboratorId: mission.collaborator_id,
        status: mission.status,
        startedAt: mission.started_at,
        createdAt: mission.created_at,
        updatedAt: mission.updated_at,
      };
    });
  }

  async getMyMissions(userId: string, page: number, limit: number, status?: string) {
    const offset = (page - 1) * limit;
    const conditions: string[] = ['m.collaborator_id = $1'];
    const values: unknown[] = [userId];
    let paramIndex = 2;

    if (status) {
      conditions.push(`m.status = $${paramIndex++}`);
      values.push(status);
    }

    const whereClause = conditions.join(' AND ');

    const result = await this.databaseService.query(
      `SELECT m.id, m.task_id, m.collaborator_id, m.status, m.started_at, m.delivered_at,
              m.validated_at, m.closed_at, m.created_at, m.updated_at,
              t.name as task_name, o.title as offer_title
       FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE ${whereClause}
       ORDER BY m.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.missions m WHERE ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        taskId: row.task_id,
        taskName: row.task_name,
        offerTitle: row.offer_title,
        collaboratorId: row.collaborator_id,
        status: row.status,
        startedAt: row.started_at,
        deliveredAt: row.delivered_at,
        validatedAt: row.validated_at,
        closedAt: row.closed_at,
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

  async getMissionById(missionId: string, userId: string) {
    const result = await this.databaseService.query(
      `SELECT m.id, m.task_id, m.collaborator_id, m.status, m.started_at, m.delivered_at,
              m.validated_at, m.closed_at, m.created_at, m.updated_at,
              t.name as task_name, o.title as offer_title, o.delegueur_id
       FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE m.id = $1`,
      [missionId],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('Mission not found');
    }

    const row = result.rows[0];
    const isCollaborator = row.collaborator_id === userId;
    const isDelegueur = row.delegueur_id === userId;

    if (!isCollaborator && !isDelegueur) {
      throw new ForbiddenException('You can only access your own missions');
    }

    return {
      id: row.id,
      taskId: row.task_id,
      taskName: row.task_name,
      offerTitle: row.offer_title,
      collaboratorId: row.collaborator_id,
      delegueurId: row.delegueur_id,
      status: row.status,
      startedAt: row.started_at,
      deliveredAt: row.delivered_at,
      validatedAt: row.validated_at,
      closedAt: row.closed_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async updateMissionStatus(missionId: string, dto: UpdateMissionStatusDto, userId: string) {
    const mission = await this.databaseService.query(
      `SELECT m.id, m.task_id, m.collaborator_id, m.status, o.delegueur_id
       FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE m.id = $1`,
      [missionId],
    );

    if (mission.rows.length === 0) {
      throw new NotFoundException('Mission not found');
    }

    const m = mission.rows[0];

    // Only collaborator can update status to delivered/cancelled
    // Only delegueur can update to validated/closed/disputed
    if (dto.status === 'delivered' || dto.status === 'cancelled') {
      if (m.collaborator_id !== userId) {
        throw new ForbiddenException('Only the collaborator can deliver or cancel a mission');
      }
    }

    if (dto.status === 'validated' || dto.status === 'closed' || dto.status === 'disputed') {
      if (m.delegueur_id !== userId) {
        throw new ForbiddenException('Only the delegueur can validate, close or dispute a mission');
      }
    }

    if (m.status === dto.status) {
      throw new ConflictException(`Mission is already ${dto.status}`);
    }

    // Validate status transitions
    const validTransitions: Record<string, string[]> = {
      'in_progress': ['delivered', 'cancelled', 'disputed'],
      'delivered': ['under_revision', 'validated', 'disputed'],
      'under_revision': ['delivered', 'validated', 'disputed'],
      'validated': ['closed'],
      'cancelled': [],
      'disputed': ['cancelled', 'in_progress'],
    };

    const allowed = validTransitions[m.status] ?? [];
    if (!allowed.includes(dto.status)) {
      throw new ConflictException(`Cannot transition from ${m.status} to ${dto.status}`);
    }

    const updateFields: string[] = ['status = $1'];
    const values: unknown[] = [dto.status];
    let paramIndex = 2;

    if (dto.status === 'delivered') {
      updateFields.push(`delivered_at = $${paramIndex++}`);
      values.push(new Date());
    }
    if (dto.status === 'validated') {
      updateFields.push(`validated_at = $${paramIndex++}`);
      values.push(new Date());
    }
    if (dto.status === 'closed') {
      updateFields.push(`closed_at = $${paramIndex++}`);
      values.push(new Date());
    }

    values.push(missionId);

    await this.databaseService.query(
      `UPDATE execution.missions SET ${updateFields.join(', ')}, updated_at = NOW() WHERE id = $${paramIndex}`,
      values,
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, `MISSION_${dto.status.toUpperCase()}`, 'mission', missionId, null],
    );

    return { message: `Mission ${dto.status} successfully` };
  }

  async getMissionsByDelegueur(userId: string, page: number, limit: number, status?: string) {
    const offset = (page - 1) * limit;
    const conditions: string[] = ['o.delegueur_id = $1'];
    const values: unknown[] = [userId];
    let paramIndex = 2;

    if (status) {
      conditions.push(`m.status = $${paramIndex++}`);
      values.push(status);
    }

    const whereClause = conditions.join(' AND ');

    const result = await this.databaseService.query(
      `SELECT m.id, m.task_id, m.collaborator_id, m.status, m.started_at, m.delivered_at,
              m.validated_at, m.closed_at, m.created_at, m.updated_at,
              t.name as task_name
       FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE ${whereClause}
       ORDER BY m.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        taskId: row.task_id,
        taskName: row.task_name,
        collaboratorId: row.collaborator_id,
        status: row.status,
        startedAt: row.started_at,
        deliveredAt: row.delivered_at,
        validatedAt: row.validated_at,
        closedAt: row.closed_at,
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
}
