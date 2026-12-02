import {
  Controller,
  Get,
  Query,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { AuditService } from './audit.service.js';
import { ListAuditLogsSchema } from './dto/audit.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type { ListAuditLogsDto } from './dto/audit.dto.js';

@Controller('api/v1/audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @Roles('ADMIN')
  async getAuditLogs(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('actorId') actorId?: string,
    @Query('action') action?: string,
    @Query('targetType') targetType?: string,
  ) {
    return this.auditService.getAuditLogs(
      parseInt(page, 10),
      parseInt(limit, 10),
      { actorId, action, targetType } as ListAuditLogsDto,
    );
  }

  @Get(':id')
  @Roles('ADMIN')
  async getAuditLogById(@Param('id') id: string) {
    return this.auditService.getAuditLogById(id);
  }

  @Get('actions')
  @Roles('ADMIN')
  async getDistinctActions() {
    return this.auditService.getDistinctActions();
  }

  @Get('target-types')
  @Roles('ADMIN')
  async getDistinctTargetTypes() {
    return this.auditService.getDistinctTargetTypes();
  }
}
