import { Module } from '@nestjs/common';
import { OffersController } from './offers.controller.js';
import { OffersService } from './offers.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { AppConfigModule } from '../../config/config.module.js';

@Module({
  imports: [DatabaseModule, AppConfigModule],
  controllers: [OffersController],
  providers: [OffersService],
  exports: [OffersService],
})
export class OffersModule {}
