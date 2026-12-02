import { registerAs } from '@nestjs/config';

export const configuration = () => ({
  port: parseInt(process.env.PORT ?? '3000', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://taskd_identity:taskd_identity_password@localhost:5432/taskd?schema=identity',
  dbPoolMax: parseInt(process.env.DB_POOL_MAX ?? '20', 10),
  dbIdleTimeout: parseInt(process.env.DB_IDLE_TIMEOUT ?? '30000', 10),
  dbConnectionTimeout: parseInt(process.env.DB_CONNECTION_TIMEOUT ?? '5000', 10),
  bcryptSaltRounds: parseInt(process.env.BCRYPT_SALT_ROUNDS ?? '12', 10),
  sessionSecret: process.env.SESSION_SECRET ?? 'default-session-secret-change-in-production',
  sessionCookieName: process.env.SESSION_COOKIE_NAME ?? 'taskd_session',
  sessionMaxAge: parseInt(process.env.SESSION_MAX_AGE ?? '604800000', 10),
  jwtSecret: process.env.JWT_SECRET ?? 'default-jwt-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '15m',
  totpEncryptionKey: process.env.TOTP_ENCRYPTION_KEY ?? 'default-totp-encryption-key-change-in-production',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  observeAppKey: process.env.OBSERVE_APP_KEY ?? '',
  observeAppSecret: process.env.OBSERVE_APP_SECRET ?? '',
});

export type AppConfig = ReturnType<typeof configuration>;
