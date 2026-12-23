import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { DatabaseService } from '../../database/database.service.js';
import { createHash } from 'node:crypto';

export const IS_PUBLIC_KEY = 'isPublic';
export const SKIP_2FA_KEY = 'skip2fa';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly databaseService: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const skip2FA = this.reflector.getAllAndOverride<boolean>(SKIP_2FA_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<Request>();
    const sessionToken = request.cookies?.['taskd_session'];

    if (!sessionToken) {
      throw new UnauthorizedException('Authentication required');
    }

    // Session tokens are high-entropy random values; SHA-256 is deterministic
    // and allows indexed lookup (bcrypt is intentionally reserved for passwords).
    const hashedToken = createHash('sha256').update(sessionToken).digest('hex');

    const result = await this.databaseService.query(
      `SELECT s.id, s.user_id, s.expires_at, u.is_active, u.is_suspended, s.is_2fa_verified
       FROM identity.sessions s
       JOIN identity.users u ON s.user_id = u.id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
      [hashedToken],
    );

    if (result.rows.length === 0) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    const session = result.rows[0];

    if (session.is_suspended) {
      throw new ForbiddenException('Account is suspended');
    }

    if (!session.is_active) {
      throw new ForbiddenException('Account is inactive');
    }

    if (!skip2FA && !session.is_2fa_verified) {
      throw new UnauthorizedException('2FA verification required');
    }

    // Attach user info and roles to request
    const rolesResult = await this.databaseService.query(
      `SELECT role FROM identity.user_roles WHERE user_id = $1`,
      [session.user_id],
    );
    const userRoles = rolesResult.rows.map((r: { role: string }) => r.role);

    (request as any).user = {
      id: session.user_id,
      isActive: session.is_active,
      isSuspended: session.is_suspended,
      roles: userRoles,
    };
    (request as any).userRoles = userRoles;
    (request as any).sessionId = session.id;

    return true;
  }
}
