import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { AppConfigModule } from '../../config/config.module.js';
import { TwoFactorModule } from '../../two-factor/two-factor.module.js';

@Module({
  imports: [DatabaseModule, AppConfigModule, TwoFactorModule],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
