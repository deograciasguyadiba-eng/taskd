import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { AssignRoleDto } from './dto/roles.dto.js';

@Injectable()
export class RolesService {
  private readonly validRoles = ['DELEGUER', 'COLLABORATEUR', 'ADMIN'];

  constructor(private readonly databaseService: DatabaseService) {}

  async listRoles(page: number, limit: number) {
    const offset = (page - 1) * limit;

    const result = await this.databaseService.query(
      `SELECT DISTINCT ur.role, COUNT(DISTINCT ur.user_id) as user_count
       FROM identity.user_roles ur
       GROUP BY ur.role
       ORDER BY ur.role
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    );

    const countResult = await this.databaseService.query(
      `SELECT COUNT(DISTINCT role) as total FROM identity.user_roles`,
    );

    const total = parseInt(countResult.rows[0].total, 10);

    return {
      data: result.rows.map((row: any) => ({
        role: row.role,
        userCount: parseInt(row.user_count, 10),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getAvailableRoles() {
    return this.validRoles.map((role) => ({ role }));
  }

  async assignRole(userId: string, dto: AssignRoleDto, actorId: string) {
    if (userId === actorId && dto.role === 'ADMIN') {
      throw new ForbiddenException('You cannot assign the ADMIN role to yourself');
    }

    // Check user exists
    const userResult = await this.databaseService.query(
      `SELECT id FROM identity.users WHERE id = $1`,
      [userId],
    );

    if (userResult.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    // Check role is valid
    if (!this.validRoles.includes(dto.role)) {
      throw new ConflictException(`Invalid role: ${dto.role}`);
    }

    // Check role not already assigned
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.user_roles WHERE user_id = $1 AND role = $2`,
      [userId, dto.role],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException(`Role ${dto.role} already assigned to this user`);
    }

    await this.databaseService.query(
      `INSERT INTO identity.user_roles (user_id, role, created_at)
       VALUES ($1, $2, NOW())`,
      [userId, dto.role],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [actorId, 'ROLE_ASSIGNED', 'user', userId, JSON.stringify({ role: dto.role })],
    );

    return { message: `Role ${dto.role} assigned successfully` };
  }

  async removeRole(userId: string, role: string, actorId: string) {
    if (userId === actorId && role === 'ADMIN') {
      throw new ForbiddenException('You cannot remove the ADMIN role from yourself');
    }

    // Check user exists
    const userResult = await this.databaseService.query(
      `SELECT id FROM identity.users WHERE id = $1`,
      [userId],
    );

    if (userResult.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    // Check role is valid
    if (!this.validRoles.includes(role)) {
      throw new ConflictException(`Invalid role: ${role}`);
    }

    // Check role is assigned
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.user_roles WHERE user_id = $1 AND role = $2`,
      [userId, role],
    );

    if (existing.rows.length === 0) {
      throw new ConflictException(`Role ${role} not assigned to this user`);
    }

    // Check user has at least one role remaining
    const rolesResult = await this.databaseService.query(
      `SELECT role FROM identity.user_roles WHERE user_id = $1`,
      [userId],
    );

    if (rolesResult.rows.length <= 1) {
      throw new ConflictException('User must have at least one role');
    }

    await this.databaseService.query(
      `DELETE FROM identity.user_roles WHERE user_id = $1 AND role = $2`,
      [userId, role],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [actorId, 'ROLE_REMOVED', 'user', userId, JSON.stringify({ role })],
    );

    return { message: `Role ${role} removed successfully` };
  }

  async getUserRoles(userId: string) {
    const result = await this.databaseService.query(
      `SELECT role FROM identity.user_roles WHERE user_id = $1 ORDER BY role`,
      [userId],
    );

    return result.rows.map((r: { role: string }) => r.role);
  }
}
