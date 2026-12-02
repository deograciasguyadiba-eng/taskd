import { Module } from '@nestjs/common';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { AppConfigModule } from '../../config/config.module.js';

@Module({
  imports: [DatabaseModule, AppConfigModule],
  controllers: [ReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
