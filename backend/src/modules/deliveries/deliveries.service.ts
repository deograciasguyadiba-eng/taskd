import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateDeliveryDto } from './dto/deliveries.dto.js';

@Injectable()
export class DeliveriesService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createDelivery(userId: string, dto: CreateDeliveryDto) {
    // Check mission exists, is in_progress, and user is the collaborator
    const missionResult = await this.databaseService.query(
      `SELECT m.id, m.collaborator_id, m.status FROM execution.missions m WHERE m.id = $1`,
      [dto.missionId],
    );

    if (missionResult.rows.length === 0) {
      throw new NotFoundException('Mission not found');
    }

    const mission = missionResult.rows[0];

    if (mission.collaborator_id !== userId) {
      throw new ForbiddenException('Only the collaborator can deliver');
    }

    if (mission.status !== 'in_progress') {
      throw new ConflictException('Mission must be in progress to deliver');
    }

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO execution.deliveries (mission_id, collaborator_id, content, files, delivered_at)
         VALUES ($1, $2, $3, $4, NOW())
         RETURNING id, mission_id, collaborator_id, content, files, delivered_at`,
        [dto.missionId, userId, dto.content, JSON.stringify(dto.files)],
      );

      const delivery = result.rows[0];

      // Update mission status to delivered
      await client.query(
        `UPDATE execution.missions SET status = 'delivered', updated_at = NOW() WHERE id = $1`,
        [dto.missionId],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'DELIVERY_CREATED', 'delivery', delivery.id, JSON.stringify({ missionId: dto.missionId })],
      );

      return {
        id: delivery.id,
        missionId: delivery.mission_id,
        collaboratorId: delivery.collaborator_id,
        content: delivery.content,
        files: delivery.files,
        deliveredAt: delivery.delivered_at,
      };
    });
  }

  async getDeliveriesByMission(missionId: string, userId: string) {
    // Verify access
    const mission = await this.databaseService.query(
      `SELECT collaborator_id, delegueur_id FROM execution.missions m
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE m.id = $1`,
      [missionId],
    );

    if (mission.rows.length === 0) {
      throw new NotFoundException('Mission not found');
    }

    const m = mission.rows[0];
    if (m.collaborator_id !== userId && m.delegueur_id !== userId) {
      throw new ForbiddenException('You can only access deliveries for your own missions');
    }

    const result = await this.databaseService.query(
      `SELECT d.id, d.mission_id, d.collaborator_id, d.content, d.files, d.delivered_at
       FROM execution.deliveries d
       WHERE d.mission_id = $1
       ORDER BY d.delivered_at DESC`,
      [missionId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      missionId: row.mission_id,
      collaboratorId: row.collaborator_id,
      content: row.content,
      files: row.files,
      deliveredAt: row.delivered_at,
    }));
  }

  async getMyDeliveries(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT d.id, d.mission_id, d.collaborator_id, d.content, d.files, d.delivered_at,
              t.name as task_name, o.title as offer_title
       FROM execution.deliveries d
       JOIN execution.missions m ON d.mission_id = m.id
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE d.collaborator_id = $1
       ORDER BY d.delivered_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.deliveries d
       JOIN execution.missions m ON d.mission_id = m.id
       WHERE d.collaborator_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        missionId: row.mission_id,
        taskName: row.task_name,
        offerTitle: row.offer_title,
        content: row.content,
        files: row.files,
        deliveredAt: row.delivered_at,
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
