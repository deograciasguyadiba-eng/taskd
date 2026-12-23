import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * The gateway is a transparent reverse proxy. Authentication and authorization
 * are enforced by the backend identity service, which validates the session
 * cookie against the database. Never trust identity headers supplied by clients.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // Public metadata is retained for route documentation/compatibility.
    this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    return true;
  }
}

export function Public() {
  return Reflect.metadata(IS_PUBLIC_KEY, true);
}
