import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { Request } from 'express';

@Injectable()
export class CorrelationIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest<Request>();
    const correlationId =
      request.headers['x-correlation-id'] ??
      request.headers['x-request-id'] ??
      this.generateId();

    // Attach to request for downstream use
    (request as any).correlationId = correlationId;

    // Add to response headers
    const response = context.switchToHttp().getResponse();
    response.setHeader('x-correlation-id', correlationId);

    return next.handle();
  }

  private generateId(): string {
    return Array.from(
      { length: 16 },
      () => '0123456789abcdef'[Math.floor(Math.random() * 16)],
    ).join('');
  }
}
