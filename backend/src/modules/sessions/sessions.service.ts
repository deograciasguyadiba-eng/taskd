import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { ConfigService } from '../../config/config.service.js';
import { hash } from 'bcryptjs';
import type { RevokeSessionDto } from './dto/sessions.dto.js';

@Injectable()
export class SessionsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
  ) {}

  async getMySessions(userId: string) {
    const result = await this.databaseService.query(
      `SELECT s.id, s.expires_at, s.created_at
       FROM identity.sessions s
       WHERE s.user_id = $1 AND s.expires_at > NOW()
       ORDER BY s.created_at DESC`,
      [userId],
    );

    return result.rows.map((row: any) => ({
      id: row.id,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      isCurrent: false, // Will be set by controller based on current session
    }));
  }

  async revokeSession(userId: string, sessionId: string, currentSessionId: string | null) {
    const existing = await this.databaseService.query(
      `SELECT id, user_id FROM identity.sessions WHERE id = $1`,
      [sessionId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Session not found');
    }

    const session = existing.rows[0];
    if (session.user_id !== userId) {
      throw new ForbiddenException('You can only revoke your own sessions');
    }

    // Cannot revoke current session via this endpoint (use logout instead)
    if (currentSessionId && sessionId === currentSessionId) {
      throw new ForbiddenException('Cannot revoke current session via this endpoint');
    }

    await this.databaseService.query(
      `DELETE FROM identity.sessions WHERE id = $1`,
      [sessionId],
    );

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'SESSION_REVOKED', 'session', sessionId, null],
    );

    return { message: 'Session revoked successfully' };
  }

  async revokeAllSessionsExceptCurrent(userId: string, currentSessionId: string | null) {
    const saltRounds = this.configService.getBcryptSaltRounds();

    if (currentSessionId) {
      const tokenHash = await hash(currentSessionId, saltRounds);
      await this.databaseService.query(
        `DELETE FROM identity.sessions WHERE user_id = $1 AND token_hash != $2`,
        [userId, tokenHash],
      );
    } else {
      await this.databaseService.query(
        `DELETE FROM identity.sessions WHERE user_id = $1`,
        [userId],
      );
    }

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'ALL_SESSIONS_REVOKED', 'user', userId, null],
    );

    return { message: 'All other sessions revoked successfully' };
  }
}
