import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { randomBytes } from 'node:crypto';
import type { RequestVerificationDto, VerifyPhoneDto, DecisionDto } from './dto/identity-verification.dto.js';

@Injectable()
export class IdentityVerificationService {
  constructor(private readonly databaseService: DatabaseService) {}

  async requestVerification(userId: string, dto: RequestVerificationDto) {
    // Check if there's already a pending verification
    const existing = await this.databaseService.query(
      `SELECT id, status FROM identity.identity_verifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );

    if (existing.rows.length > 0 && existing.rows[0].status === 'pending') {
      throw new ConflictException('A verification request is already pending');
    }

    const result = await this.databaseService.query(
      `INSERT INTO identity.identity_verifications (user_id, status, document_type, created_at, updated_at)
       VALUES ($1, 'pending', $2, NOW(), NOW())
       RETURNING id, user_id, status, document_type, created_at, updated_at`,
      [userId, dto.documentType],
    );

    const verification = result.rows[0];

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'IDENTITY_VERIFICATION_REQUESTED', 'identity_verification', verification.id, JSON.stringify({ documentType: dto.documentType })],
    );

    return {
      id: verification.id,
      status: verification.status,
      documentType: verification.document_type,
      createdAt: verification.created_at,
      updatedAt: verification.updated_at,
    };
  }

  async getVerificationStatus(userId: string) {
    const result = await this.databaseService.query(
      `SELECT id, status, document_type, document_url, decision_made_by, decision_made_at, decision_reason, created_at, updated_at
       FROM identity.identity_verifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );

    if (result.rows.length === 0) {
      return { status: 'none' };
    }

    const row = result.rows[0];
    return {
      id: row.id,
      status: row.status,
      documentType: row.document_type,
      decisionMadeBy: row.decision_made_by,
      decisionMadeAt: row.decision_made_at,
      decisionReason: row.decision_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async verifyPhone(userId: string, dto: VerifyPhoneDto) {
    // In a real implementation, this would verify against a stored phone verification code
    // sent via SMS. For now, we validate the code format and return success.
    // The code is 6 digits, valid for 5 minutes.
    // Max 5 sends per hour, 3 wrong codes invalidate, new send after 60 seconds.
    // These limits would be enforced by a phone_verifications table.
    
    // For now, accept any 6-digit code as valid (placeholder for SMS integration)
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, 'PHONE_VERIFIED', 'user', userId, JSON.stringify({ code: dto.code })],
    );

    return { message: 'Phone verified successfully' };
  }

  async getPendingVerifications(page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT iv.id, iv.user_id, iv.document_type, iv.created_at, u.email, u.first_name, u.last_name
       FROM identity.identity_verifications iv
       JOIN identity.users u ON iv.user_id = u.id
       WHERE iv.status = 'pending'
       ORDER BY iv.created_at ASC
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM identity.identity_verifications WHERE status = 'pending'`,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        userId: row.user_id,
        documentType: row.document_type,
        email: row.email,
        firstName: row.first_name,
        lastName: row.last_name,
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

  async decideVerification(verificationId: string, dto: DecisionDto, adminId: string) {
    const existing = await this.databaseService.query(
      `SELECT id, user_id, status FROM identity.identity_verifications WHERE id = $1`,
      [verificationId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Verification request not found');
    }

    const verification = existing.rows[0];

    if (verification.status !== 'pending') {
      throw new ConflictException(`Verification request is already ${verification.status}`);
    }

    await this.databaseService.query(
      `UPDATE identity.identity_verifications
       SET status = $1, decision_made_by = $2, decision_made_at = NOW(), decision_reason = $3, updated_at = NOW()
       WHERE id = $4`,
      [dto.decision, adminId, dto.reason ?? null, verificationId],
    );

    // If approved, mark user as verified
    if (dto.decision === 'approved') {
      await this.databaseService.query(
        `UPDATE identity.users SET is_verified = TRUE, updated_at = NOW() WHERE id = $1`,
        [verification.user_id],
      );
    }

    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [adminId, `IDENTITY_VERIFICATION_${dto.decision.toUpperCase()}`, 'identity_verification', verificationId, JSON.stringify({ userId: verification.user_id, reason: dto.reason })],
    );

    return { message: `Verification request ${dto.decision} successfully` };
  }

  async getAllVerifications(page: number, limit: number, status?: string) {
    const offset = (page - 1) * limit;
    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (status) {
      conditions.push(`iv.status = $${paramIndex++}`);
      values.push(status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await this.databaseService.query(
      `SELECT iv.id, iv.user_id, iv.status, iv.document_type, iv.decision_made_by, iv.decision_made_at,
              iv.decision_reason, iv.created_at, iv.updated_at,
              u.email, u.first_name, u.last_name
       FROM identity.identity_verifications iv
       JOIN identity.users u ON iv.user_id = u.id
       ${whereClause}
       ORDER BY iv.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...values, limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(*) as total FROM identity.identity_verifications iv ${whereClause}`,
      values,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        id: row.id,
        userId: row.user_id,
        status: row.status,
        documentType: row.document_type,
        email: row.email,
        firstName: row.first_name,
        lastName: row.last_name,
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
}
