import { Injectable } from '@nestjs/common';
import { ConfigService as NestConfigService } from '@nestjs/config';
import { AppConfig } from './configuration.js';

@Injectable()
export class ConfigService {
  constructor(private readonly configService: NestConfigService<AppConfig, true>) {}

  get<K extends keyof AppConfig>(key: K): AppConfig[K] {
    return this.configService.get(key, { infer: true }) as AppConfig[K];
  }

  getPort(): number {
    return this.get('port');
  }

  getDatabaseUrl(): string {
    return this.get('databaseUrl');
  }

  getBcryptSaltRounds(): number {
    return this.get('bcryptSaltRounds');
  }

  getSessionSecret(): string {
    return this.get('sessionSecret');
  }

  getSessionCookieName(): string {
    return this.get('sessionCookieName');
  }

  getSessionMaxAge(): number {
    return this.get('sessionMaxAge');
  }

  getJwtSecret(): string {
    return this.get('jwtSecret');
  }

  getJwtExpiresIn(): string {
    return this.get('jwtExpiresIn');
  }

  getTotpEncryptionKey(): string {
    return this.get('totpEncryptionKey');
  }

  getCorsOrigin(): string {
    return this.get('corsOrigin');
  }

  getObserveAppKey(): string {
    return this.get('observeAppKey');
  }

  getObserveAppSecret(): string {
    return this.get('observeAppSecret');
  }
}
