import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { AppConfigModule } from '../../config/config.module.js';

@Module({
  imports: [DatabaseModule, AppConfigModule],
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
