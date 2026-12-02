import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { SandboxPaymentProvider } from './providers/sandbox-payment.provider.js';
import { DatabaseModule } from '../../database/database.module.js';
import { AppConfigModule } from '../../config/config.module.js';

@Module({
  imports: [DatabaseModule, AppConfigModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, SandboxPaymentProvider],
  exports: [PaymentsService],
})
export class PaymentsModule {}
