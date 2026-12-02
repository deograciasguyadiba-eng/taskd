import { Module } from '@nestjs/common';
import { TwoFactorController } from './two-factor.controller.js';
import { TwoFactorService } from './two-factor.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { AppConfigModule } from '../config/config.module.js';

@Module({
  imports: [DatabaseModule, AppConfigModule],
  controllers: [TwoFactorController],
  providers: [TwoFactorService],
  exports: [TwoFactorService],
})
export class TwoFactorModule {}
