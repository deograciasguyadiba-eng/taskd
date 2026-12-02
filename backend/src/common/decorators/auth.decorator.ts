import { SetMetadata, applyDecorators, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../guards/session.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';

export const ROLES_KEY = 'roles';
export const IS_PUBLIC_KEY = 'isPublic';
export const SKIP_2FA_KEY = 'skip2fa';

export function Public() {
  return applyDecorators(
    SetMetadata(IS_PUBLIC_KEY, true),
    // SessionGuard will check this metadata and skip authentication
  );
}

export function Skip2FA() {
  return SetMetadata(SKIP_2FA_KEY, true);
}

export function Roles(...roles: string[]) {
  return applyDecorators(
    SetMetadata(ROLES_KEY, roles),
    UseGuards(SessionGuard, RolesGuard),
  );
}

export function Auth() {
  return applyDecorators(
    UseGuards(SessionGuard),
  );
}
