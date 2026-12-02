import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateDisputeDto, DecideDisputeDto } from './dto/disputes.dto.js';

@Injectable()
export class DisputesService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createDispute(userId: string, dto: CreateDisputeDto) {
    // Check mission exists, is in delivered/under_revision/validated status
    const missionResult = await this.databaseService.query(
      `SELECT m.id, m.collaborator_id, m.status, o.delegueur_id
       FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE m.id = $1`,
      [dto.missionId],
    );

    if (missionResult.rows.length === 0) {
      throw new NotFoundException('Mission not found');
    }

    const mission = missionResult.rows[0];

    // User must be collaborator or delegueur
    if (mission.collaborator_id !== userId && mission.delegueur_id !== userId) {
      throw new ForbiddenException('You can only open disputes for your own missions');
    }

    // Check no existing open dispute
    const existing = await this.databaseService.query(
      `SELECT id FROM execution.disputes WHERE mission_id = $1 AND status = 'open'`,
      [dto.missionId],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('An open dispute already exists for this mission');
    }

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO execution.disputes (mission_id, opened_by, reason, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'open', NOW(), NOW())
         RETURNING id, mission_id, opened_by, reason, status, created_at, updated_at`,
        [dto.missionId, userId, dto.reason],
      );

      const dispute = result.rows[0];

      // Update mission status to disputed
      await client.query(
        `UPDATE execution.missions SET status = 'disputed', updated_at = NOW() WHERE id = $1`,
        [dto.missionId],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'DISPUTE_OPENED', 'dispute', dispute.id, JSON.stringify({ missionId: dto.missionId, reason: dto.reason })],
      );

      return {
        id: dispute.id,
        missionId: dispute.mission_id,
        openedBy: dispute.opened_by,
        reason: dispute.reason,
        status: dispute.status,
        createdAt: dispute.created_at,
        updatedAt: dispute.updated_at,
      };
    });
  }

  async getMyDisputes(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT d.id, d.mission_id, d.opened_by, d.reason, d.status, d.created_at, d.updated_at,
              t.name as task_name
       FROM execution.disputes d
       JOIN execution.missions m ON d.mission_id = m.id
       JOIN offer.tasks t ON m.task_id = t.id
       WHERE d.opened_by = $1
       ORDER BY d.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.disputes WHERE opened_by = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        missionId: row.mission_id,
        taskName: row.task_name,
        openedBy: row.opened_by,
        reason: row.reason,
        status: row.status,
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

  async getAllDisputes(page: number, limit: number, status?: string) {
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (status) {
      conditions.push(`d.status = $${paramIndex++}`);
      values.push(status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT d.id, d.mission_id, d.opened_by, d.reason, d.status, d.decision_made_by,
              d.decision_made_at, d.decision_reason, d.created_at, d.updated_at,
              t.name as task_name,
              u.email as opener_email, u.first_name as opener_first_name, u.last_name as opener_last_name
       FROM execution.disputes d
       JOIN execution.missions m ON d.mission_id = m.id
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN identity.users u ON d.opened_by = u.id
       ${whereClause}
       ORDER BY d.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.disputes d ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        missionId: row.mission_id,
        taskName: row.task_name,
        openedBy: row.opened_by,
        openerName: `${row.opener_first_name} ${row.opener_last_name}`,
        openerEmail: row.opener_email,
        reason: row.reason,
        status: row.status,
        decisionMadeBy: row.decision_made_by,
        decisionMadeAt: row.decision_made_at,
        decisionReason: row.decision_reason,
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

  async decideDispute(disputeId: string, adminId: string, dto: DecideDisputeDto) {
    const dispute = await this.databaseService.query(
      `SELECT d.id, d.mission_id, d.status FROM execution.disputes d WHERE d.id = $1`,
      [disputeId],
    );

    if (dispute.rows.length === 0) {
      throw new NotFoundException('Dispute not found');
    }

    const d = dispute.rows[0];

    if (d.status !== 'open') {
      throw new ConflictException('Dispute already resolved or closed');
    }

    return this.databaseService.transaction(async (client) => {
      await client.query(
        `UPDATE execution.disputes
         SET status = $1, decision_made_by = $2, decision_made_at = NOW(), decision_reason = $3, updated_at = NOW()
         WHERE id = $4`,
        [dto.decision, adminId, dto.decisionReason ?? null, disputeId],
      );

      // Update mission status based on decision
      if (dto.decision === 'resolved') {
        await client.query(
          `UPDATE execution.missions SET status = 'validated', updated_at = NOW() WHERE id = $1`,
          [d.mission_id],
        );
      } else {
        await client.query(
          `UPDATE execution.missions SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
          [d.mission_id],
        );
      }

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [adminId, `DISPUTE_${dto.decision.toUpperCase()}`, 'dispute', disputeId, JSON.stringify({ missionId: d.mission_id, reason: dto.decisionReason })],
      );

      return { message: `Dispute ${dto.decision} successfully` };
    });
  }
}
