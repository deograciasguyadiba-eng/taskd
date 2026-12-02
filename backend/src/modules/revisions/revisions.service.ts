import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateRevisionDto } from './dto/revisions.dto.js';

@Injectable()
export class RevisionsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createRevision(userId: string, dto: CreateRevisionDto) {
    // Check delivery exists and mission is delivered or under_revision
    const deliveryResult = await this.databaseService.query(
      `SELECT d.id, d.mission_id, d.collaborator_id, m.status as mission_status, m.collaborator_id as mission_collaborator_id, o.delegueur_id
       FROM execution.deliveries d
       JOIN execution.missions m ON d.mission_id = m.id
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE d.id = $1`,
      [dto.deliveryId],
    );

    if (deliveryResult.rows.length === 0) {
      throw new NotFoundException('Delivery not found');
    }

    const delivery = deliveryResult.rows[0];

    // Only delegueur can request revision
    if (delivery.delegueur_id !== userId) {
      throw new ForbiddenException('Only the delegueur can request revisions');
    }

    if (delivery.mission_status !== 'delivered' && delivery.mission_status !== 'under_revision') {
      throw new ConflictException('Revision can only be requested on delivered or under_revision missions');
    }

    // Count existing revisions for this mission (max 2 per mission - US-28)
    const revisionCount = await this.databaseService.query(
      `SELECT COUNT(*) as count FROM execution.revisions WHERE delivery_id IN (
         SELECT id FROM execution.deliveries WHERE mission_id = $1
       )`,
      [delivery.mission_id],
    );

    if (parseInt(revisionCount.rows[0].count, 10) >= 2) {
      throw new ConflictException('Maximum 2 revisions allowed per mission');
    }

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO execution.revisions (delivery_id, requested_by, reason, status, created_at)
         VALUES ($1, $2, $3, 'pending', NOW())
         RETURNING id, delivery_id, requested_by, reason, status, created_at`,
        [dto.deliveryId, userId, dto.reason],
      );

      const revision = result.rows[0];

      // Update mission status to under_revision
      await client.query(
        `UPDATE execution.missions SET status = 'under_revision', updated_at = NOW() WHERE id = $1`,
        [delivery.mission_id],
      );

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'REVISION_REQUESTED', 'revision', revision.id, JSON.stringify({ deliveryId: dto.deliveryId, reason: dto.reason })],
      );

      return {
        id: revision.id,
        deliveryId: revision.delivery_id,
        requestedBy: revision.requested_by,
        reason: revision.reason,
        status: revision.status,
        createdAt: revision.created_at,
      };
    });
  }

  async getRevisionsByDelivery(deliveryId: string, userId: string) {
    // Verify access
    const delivery = await this.databaseService.query(
      `SELECT d.id, d.collaborator_id, m.collaborator_id as mission_collaborator_id, o.delegueur_id
       FROM execution.deliveries d
       JOIN execution.missions m ON d.mission_id = m.id
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE d.id = $1`,
      [deliveryId],
    );

    if (delivery.rows.length === 0) {
      throw new NotFoundException('Delivery not found');
    }

    const d = delivery.rows[0];
    if (d.collaborator_id !== userId && d.delegueur_id !== userId) {
      throw new ForbiddenException('You can only access revisions for your own deliveries');
    }

    const result = await this.databaseService.query(
      `SELECT r.id, r.delivery_id, r.requested_by, r.reason, r.status, r.created_at,
              u.email, u.first_name, u.last_name
       FROM execution.revisions r
       JOIN identity.users u ON r.requested_by = u.id
       WHERE r.delivery_id = $1
       ORDER BY r.created_at DESC`,
      [deliveryId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      deliveryId: row.delivery_id,
      requestedBy: row.requested_by,
      requestedByName: `${row.first_name} ${row.last_name}`,
      reason: row.reason,
      status: row.status,
      createdAt: row.created_at,
    }));
  }

  async respondToRevision(revisionId: string, userId: string, decision: 'accepted' | 'rejected') {
    const revision = await this.databaseService.query(
      `SELECT r.id, r.delivery_id, r.status, r.requested_by, m.collaborator_id, m.delegueur_id
       FROM execution.revisions r
       JOIN execution.deliveries d ON r.delivery_id = d.id
       JOIN execution.missions m ON d.mission_id = m.id
       JOIN offer.tasks t ON m.task_id = t.id
       JOIN offer.offers o ON t.offer_id = o.id
       WHERE r.id = $1`,
      [revisionId],
    );

    if (revision.rows.length === 0) {
      throw new NotFoundException('Revision not found');
    }

    const rev = revision.rows[0];

    // Only collaborator can respond to revision
    if (rev.collaborator_id !== userId) {
      throw new ForbiddenException('Only the collaborator can respond to revision requests');
    }

    if (rev.status !== 'pending') {
      throw new ConflictException('Revision already processed');
    }

    return this.databaseService.transaction(async (client) => {
      await client.query(
        `UPDATE execution.revisions SET status = $1 WHERE id = $2`,
        [decision, revisionId],
      );

      if (decision === 'accepted') {
        // Mission goes back to delivered (collaborator will submit new delivery)
        await client.query(
          `UPDATE execution.missions SET status = 'delivered', updated_at = NOW() WHERE id = $1`,
          [rev.mission_id],
        );
      } else {
        // Mission stays under_revision or goes back to in_progress? 
        // If rejected, mission stays under_revision awaiting new delivery
        await client.query(
          `UPDATE execution.missions SET status = 'under_revision', updated_at = NOW() WHERE id = $1`,
          [rev.mission_id],
        );
      }

      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, `REVISION_${decision.toUpperCase()}`, 'revision', revisionId, null],
      );

      return { message: `Revision ${decision} successfully` };
    });
  }
}
