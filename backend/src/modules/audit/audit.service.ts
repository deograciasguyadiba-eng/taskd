import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import type { ListAuditLogsDto } from './dto/audit.dto.js';

@Injectable()
export class AuditService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getAuditLogs(page: number, limit: number, filters?: ListAuditLogsDto) {
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (filters?.actorId) {
      conditions.push(`actor_id = $${paramIndex++}`);
      values.push(filters.actorId);
    }

    if (filters?.action) {
      conditions.push(`action = $${paramIndex++}`);
      values.push(filters.action);
    }

    if (filters?.targetType) {
      conditions.push(`target_type = $${paramIndex++}`);
      values.push(filters.targetType);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT al.id, al.actor_id, al.action, al.target_type, al.target_id, al.metadata, al.created_at,
              u.email as actor_email, u.first_name as actor_first_name, u.last_name as actor_last_name
       FROM identity.audit_logs al
       LEFT JOIN identity.users u ON al.actor_id = u.id
       ${whereClause}
       ORDER BY al.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM identity.audit_logs al ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        actorId: row.actor_id,
        actorEmail: row.actor_email,
        actorFirstName: row.actor_first_name,
        actorLastName: row.actor_last_name,
        action: row.action,
        targetType: row.target_type,
        targetId: row.target_id,
        metadata: row.metadata,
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

  async getAuditLogById(logId: string) {
    const result = await this.databaseService.query(
      `SELECT al.id, al.actor_id, al.action, al.target_type, al.target_id, al.metadata, al.created_at,
              u.email as actor_email, u.first_name as actor_first_name, u.last_name as actor_last_name
       FROM identity.audit_logs al
       LEFT JOIN identity.users u ON al.actor_id = u.id
       WHERE al.id = $1`,
      [logId],
    );

    if (result.rows.length === 0) {
      throw new NotFoundException('Audit log not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      actorId: row.actor_id,
      actorEmail: row.actor_email,
      actorFirstName: row.actor_first_name,
      actorLastName: row.actor_last_name,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      metadata: row.metadata,
      createdAt: row.created_at,
    };
  }

  async getDistinctActions() {
    const result = await this.databaseService.query(
      `SELECT DISTINCT action FROM identity.audit_logs ORDER BY action`,
    );

    return result.rows.map((r: { action: string }) => r.action);
  }

  async getDistinctTargetTypes() {
    const result = await this.databaseService.query(
      `SELECT DISTINCT target_type FROM identity.audit_logs ORDER BY target_type`,
    );

    return result.rows.map((r: { target_type: string }) => r.target_type);
  }
}
