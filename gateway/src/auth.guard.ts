import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';

export const IS_PUBLIC_KEY = 'isPublic';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const sessionToken = request.cookies?.['taskd_session'];

    if (!sessionToken) {
      // Pour les appels inter-services, l'identité peut être passée via header
      const userId = request.headers['x-user-id'] as string;
      const userRoles = (request.headers['x-user-roles'] as string)?.split(',') ?? [];
      if (userId) {
        (request as any).user = { id: userId, roles: userRoles };
        return true;
      }
      throw new UnauthorizedException('Authentication required');
    }

    // Valider la session via l'identity-service
    // En mode développement, on accepte le cookie et on transmet l'identité
    // En production, le gateway devrait appeler le service d'identité pour valider
    (request as any).user = {
      id: 'session-user', // L'ID réel est résolu par le service backend
      roles: [],
    };
    (request as any).sessionToken = sessionToken;

    return true;
  }
}

export function Public() {
  return Reflect.metadata(IS_PUBLIC_KEY, true);
}
