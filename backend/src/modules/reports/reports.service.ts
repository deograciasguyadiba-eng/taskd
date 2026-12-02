import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { CreateReportDto } from './dto/reports.dto.js';

@Injectable()
export class ReportsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createReport(userId: string, dto: CreateReportDto) {
    return this.databaseService.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO execution.reports (reporter_id, target_type, target_id, reason, status, created_at)
         VALUES ($1, $2, $3, $4, 'pending', NOW())
         RETURNING id, reporter_id, target_type, target_id, reason, status, created_at`,
        [userId, dto.targetType, dto.targetId, dto.reason],
      );

      const report = result.rows[0];

      // Create audit log
      await client.query(
        `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [userId, 'REPORT_CREATED', 'report', report.id, JSON.stringify({ targetType: dto.targetType, targetId: dto.targetId, reason: dto.reason })],
      );

      return {
        id: report.id,
        reporterId: report.reporter_id,
        targetType: report.target_type,
        targetId: report.target_id,
        reason: report.reason,
        status: report.status,
        createdAt: report.created_at,
      };
    });
  }

  async getMyReports(userId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT id, reporter_id, target_type, target_id, reason, status, created_at
       FROM execution.reports
       WHERE reporter_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.reports WHERE reporter_id = $1`,
      [userId],
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        reporterId: row.reporter_id,
        targetType: row.target_type,
        targetId: row.target_id,
        reason: row.reason,
        status: row.status,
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

  async getAllReports(page: number, limit: number, status?: string) {
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (status) {
      conditions.push(`status = $${paramIndex++}`);
      values.push(status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT id, reporter_id, target_type, target_id, reason, status, created_at,
              u.email, u.first_name, u.last_name
       FROM execution.reports r
       JOIN identity.users u ON r.reporter_id = u.id
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM execution.reports ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        reporterId: row.reporter_id,
        reporterName: `${row.first_name} ${row.last_name}`,
        reporterEmail: row.email,
        targetType: row.target_type,
        targetId: row.target_id,
        reason: row.reason,
        status: row.status,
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
}
