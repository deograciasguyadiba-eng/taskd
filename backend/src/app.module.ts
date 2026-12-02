import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { ProfilesModule } from './modules/profiles/profiles.module.js';
import { CvModule } from './modules/cv/cv.module.js';
import { IdentityVerificationModule } from './modules/identity-verification/identity-verification.module.js';
import { SessionsModule } from './modules/sessions/sessions.module.js';
import { SkillsModule } from './modules/skills/skills.module.js';
import { OffersModule } from './modules/offers/offers.module.js';
import { TasksModule } from './modules/tasks/tasks.module.js';
import { ApplicationsModule } from './modules/applications/applications.module.js';
import { MissionsModule } from './modules/missions/missions.module.js';
import { DeliveriesModule } from './modules/deliveries/deliveries.module.js';
import { RevisionsModule } from './modules/revisions/revisions.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { DisputesModule } from './modules/disputes/disputes.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { TwoFactorModule } from './two-factor/two-factor.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { CommunicationModule } from './modules/communication/communication.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { APP_GUARD, APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { SessionGuard } from './common/guards/session.guard.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor.js';
import { CorrelationIdInterceptor } from './common/interceptors/correlation-id.interceptor.js';
import { createObserveModule } from '@nestjs/observe';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    AuthModule,
    UsersModule,
    RolesModule,
    ProfilesModule,
    CvModule,
    IdentityVerificationModule,
    SessionsModule,
    AuditModule,
    TwoFactorModule,
    SkillsModule,
    OffersModule,
    TasksModule,
    ApplicationsModule,
    MissionsModule,
    DeliveriesModule,
    RevisionsModule,
    ReviewsModule,
    DisputesModule,
    ReportsModule,
    PaymentsModule,
    CommunicationModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
      {
        name: 'auth',
        ttl: 900000,
        limit: 5,
      },
    ]),
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'taskd-identity-service',
    }),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: SessionGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: CorrelationIdInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
  ],
})
export class AppModule {}
