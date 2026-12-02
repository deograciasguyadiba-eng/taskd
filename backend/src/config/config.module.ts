import { Module } from '@nestjs/common';
import * as nestConfig from '@nestjs/config';
import { configuration } from './configuration.js';
import { ConfigService } from './config.service.js';

@Module({
  imports: [
    nestConfig.ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      envFilePath: ['.env'],
    }),
  ],
  providers: [ConfigService],
  exports: [ConfigService],
})
export class AppConfigModule {}
