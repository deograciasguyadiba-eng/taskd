import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateReviewDto } from './dto/reviews.dto.js';

@Injectable()
export class ReviewsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createReview(userId: string, dto: CreateReviewDto) {
    // Check mission exists, is validated, and user is a participant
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

    if (mission.status !== 'validated') {
      throw new ConflictException('Can only review validated missions');
    }

    // User must be collaborator or delegueur
    if (mission.collaborator_id !== userId && mission.delegueur_id !== userId) {
      throw new ForbiddenException('You can only review your own missions');
    }

    // Determine target (the other party)
    const targetId = mission.collaborator_id === userId ? mission.delegueur_id : mission.collaborator_id;
    if (dto.targetId !== targetId) {
      throw new ConflictException('Invalid target ID');
    }

    // Check no existing review from this user on this mission (US-36: one review per party)
    const existing = await this.databaseService.query(
      `SELECT id FROM execution.reviews WHERE mission_id = $1 AND author_id = $2`,
      [dto.missionId, userId],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('You have already reviewed this mission');
    }

    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO execution.reviews (mission_id, author_id, target_id, rating, comment, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         RETURNING id, mission_id, author_id, target_id, rating, comment, created_at`,
        [dto.missionId, userId, dto.targetId, dto.rating, dto.comment ?? null],
      );

      const review = result.rows[0];

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'REVIEW_CREATED', 'review', review.id, JSON.stringify({ missionId: dto.missionId, rating: dto.rating })],
      );

      return {
        id: review.id,
        missionId: review.mission_id,
        authorId: review.author_id,
        targetId: review.target_id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.created_at,
      };
    });
  }

  async getReviewsByMission(missionId: string, userId: string) {
    // Verify access
    const mission = await this.databaseService.query(
      `SELECT m.collaborator_id, o.delegueur_id FROM execution.missions m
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
      throw new ForbiddenException('You can only access reviews for your own missions');
    }

    const result = await this.databaseService.query(
      `SELECT r.id, r.mission_id, r.author_id, r.target_id, r.rating, r.comment, r.created_at,
              u.email, u.first_name, u.last_name
       FROM execution.reviews r
       JOIN identity.users u ON r.author_id = u.id
       WHERE r.mission_id = $1
       ORDER BY r.created_at DESC`,
      [missionId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      missionId: row.mission_id,
      authorId: row.author_id,
      authorName: `${row.first_name} ${row.last_name}`,
      targetId: row.target_id,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.created_at,
    }));
  }

  async getReviewsByUser(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT r.id, r.mission_id, r.author_id, r.target_id, r.rating, r.comment, r.created_at,
              t.name as task_name
       FROM execution.reviews r
       JOIN execution.missions m ON r.mission_id = m.id
       JOIN offer.tasks t ON m.task_id = t.id
       WHERE r.target_id = $1
       ORDER BY r.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.reviews WHERE target_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        missionId: row.mission_id,
        authorId: row.author_id,
        rating: row.rating,
        comment: row.comment,
        taskName: row.task_name,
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

  async getAverageRating(userId: string) {
    const result = await this.databaseService.query(
      `SELECT AVG(rating) as avg_rating, COUNT(*) as review_count
       FROM execution.reviews
       WHERE target_id = $1`,
      [userId],
    );

    const row = result.rows[0];
    return {
      userId,
      averageRating: row.avg_rating ? parseFloat(row.avg_rating) : 0,
      reviewCount: parseInt(row.review_count, 10),
    };
  }
}
