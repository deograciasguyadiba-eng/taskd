import {
  Controller,
  Get,
  Delete,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { SessionsService } from './sessions.service.js';
import { RevokeSessionSchema } from './dto/sessions.dto.js';
import { Auth } from '../../common/decorators/auth.decorator.js';
import type { RevokeSessionDto } from './dto/sessions.dto.js';

@Controller('api/v1/sessions')
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get()
  @Auth()
  async getMySessions(@Req() req: Request) {
    const userId = (req as any).user.id;
    const currentSessionId = (req as any).sessionId;
    const sessions = await this.sessionsService.getMySessions(userId);

    // Mark current session
    return sessions.map((s: any) => ({
      ...s,
      isCurrent: s.id === currentSessionId,
    }));
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async revokeSession(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    const currentSessionId = (req as any).sessionId;
    return this.sessionsService.revokeSession(userId, id, currentSessionId);
  }

  @Delete()
  @Auth()
  @HttpCode(HttpStatus.OK)
  async revokeAllExceptCurrent(@Req() req: Request) {
    const userId = (req as any).user.id;
    const currentSessionId = (req as any).sessionId;
    return this.sessionsService.revokeAllSessionsExceptCurrent(userId, currentSessionId);
  }
}
