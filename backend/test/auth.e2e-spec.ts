import 'dotenv/config';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://taskd_identity:taskd_identity_password@localhost:5432/taskd?schema=identity';
process.env.BCRYPT_SALT_ROUNDS = process.env.BCRYPT_SALT_ROUNDS || '12';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-min-32-chars';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-min-32-chars';
process.env.TOTP_ENCRYPTION_KEY = process.env.TOTP_ENCRYPTION_KEY || 'test-totp-encryption-key-32-chars-min';
process.env.CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:3000';
process.env.PORT = process.env.PORT || '3000';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { hash, compare } from 'bcryptjs';

const saltRounds = 10;

// Smart mock that returns values based on SQL query content
function createMockDatabaseService() {
  const queries: { [key: string]: any } = {};

  return {
    query: vi.fn(async (text: string, params?: unknown[]) => {
      // Registration: check existing email
      if (text.includes("SELECT id FROM identity.users WHERE email = $1")) {
        return { rows: [] };
      }
      // Registration: insert user (inside transaction)
      if (text.includes("INSERT INTO identity.users") && text.includes("RETURNING")) {
        return { rows: [{ id: 'user-123', email: 'test@example.com', first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: false, is_verified: false, email_verified: false, created_at: new Date() }] };
      }
      // Login: check recent failures
      if (text.includes("SELECT COUNT(*) as count FROM identity.login_attempts")) {
        return { rows: [{ count: '0' }] };
      }
      // Login: find user by email
      if (text.includes("SELECT u.id, u.email, u.password_hash")) {
        const passwordHash = await hash('SecurePass123', saltRounds);
        return { rows: [{ id: 'user-123', email: 'test@example.com', password_hash: passwordHash, first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: false, is_verified: true, email_verified: true }] };
      }
      // Login: get roles
      if (text.includes("SELECT role FROM identity.user_roles WHERE user_id = $1")) {
        return { rows: [{ role: 'DELEGUER' }] };
      }
      // Login: create session
      if (text.includes("INSERT INTO identity.sessions") && text.includes("RETURNING")) {
        return { rows: [{ id: 'session-123', expires_at: new Date(Date.now() + 86400000) }] };
      }
      // Session validation (used by SessionGuard)
      if (text.includes('identity.sessions') && text.includes('token_hash')) {
        return { rows: [{ id: 'session-123', user_id: 'user-123', expires_at: new Date(Date.now() + 86400000), is_active: true, is_suspended: false }] };
      }
      // Forgot password: find user
      if (text.includes("SELECT id FROM identity.users WHERE email = $1 AND is_active = TRUE")) {
        return { rows: [{ id: 'user-123' }] };
      }
      // Forgot password: check rate limit
      if (text.includes("SELECT COUNT(*) as count FROM identity.password_resets")) {
        return { rows: [{ count: '0' }] };
      }
      // Verify email: find valid token
      if (text.includes("SELECT ev.id, ev.user_id, ev.token_hash FROM identity.email_verifications")) {
        const tokenHash = await hash('verify-token-123', saltRounds);
        return { rows: [{ id: 'verify-1', user_id: 'user-123', token_hash: tokenHash, expires_at: new Date(Date.now() + 86400000), used_at: null }] };
      }
      // Default: empty result
      return { rows: [] };
    }),
    transaction: vi.fn(async (callback: any) => {
      const mockClient = {
        query: vi.fn(async (text: string, params?: unknown[]) => {
          // Inside transaction: insert user
          if (text.includes("INSERT INTO identity.users") && text.includes("RETURNING")) {
            return { rows: [{ id: 'user-123', email: 'test@example.com', first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: false, is_verified: false, email_verified: false, created_at: new Date() }] };
          }
          // Inside transaction: insert user_roles
          if (text.includes("INSERT INTO identity.user_roles")) {
            return undefined;
          }
          // Inside transaction: insert email_verifications
          if (text.includes("INSERT INTO identity.email_verifications")) {
            return undefined;
          }
          // Inside transaction: insert audit_logs
          if (text.includes("INSERT INTO identity.audit_logs")) {
            return undefined;
          }
          // Inside transaction: update user password
          if (text.includes("UPDATE identity.users SET password_hash")) {
            return undefined;
          }
          // Inside transaction: update password_resets
          if (text.includes("UPDATE identity.password_resets SET used_at")) {
            return undefined;
          }
          // Inside transaction: delete sessions
          if (text.includes("DELETE FROM identity.sessions")) {
            return undefined;
          }
          // Default
          return { rows: [] };
        }),
      };
      return callback(mockClient);
    }),
    getClient: vi.fn(),
  };
}

const mockDatabaseService = createMockDatabaseService();

describe('AuthController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(mockDatabaseService)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Given valid registration data, When POST /api/v1/auth/register, Then', () => {
    it('should return 201 and create user', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'test@example.com',
          password: 'SecurePass123',
          firstName: 'John',
          lastName: 'Doe',
          acceptTerms: true,
        })
        .expect(201);

      expect(response.body.data.user.email).toBe('test@example.com');
      expect(response.body.error).toBeNull();
    });

    it('should return 400 for invalid data', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'invalid-email',
          password: 'short',
          firstName: '',
          lastName: '',
          acceptTerms: false,
        })
        .expect(400);

      expect(response.body.error.code).toBe(400);
      expect(response.body.error.message).toBe('Validation failed');
      expect(response.body.error.errors).toBeDefined();
    });

    it('should return 409 for existing email', async () => {
      // Override the query mock for this specific test
      const originalQuery = mockDatabaseService.query;
      mockDatabaseService.query = vi.fn(async (text: string) => {
        if (text.includes("SELECT id FROM identity.users WHERE email = $1")) {
          return { rows: [{ id: 'existing-123' }] };
        }
        return { rows: [] };
      });

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'existing@example.com',
          password: 'SecurePass123',
          firstName: 'John',
          lastName: 'Doe',
          acceptTerms: true,
        })
        .expect(409);

      mockDatabaseService.query = originalQuery;
    });
  });

  describe('Given valid login credentials, When POST /api/v1/auth/login, Then', () => {
    it('should return 200 and set session cookie', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'test@example.com',
          password: 'SecurePass123',
        })
        .expect(200);

      expect(response.body.data.user.email).toBe('test@example.com');
      expect(response.headers['set-cookie']).toBeDefined();
      expect(response.body.error).toBeNull();
    });

    it('should return 401 for invalid credentials', async () => {
      // Override to return a hash that won't match 'WrongPassword123'
      const originalQuery = mockDatabaseService.query;
      mockDatabaseService.query = vi.fn(async (text: string) => {
        if (text.includes("SELECT COUNT(*) as count FROM identity.login_attempts")) {
          return { rows: [{ count: '0' }] };
        }
        if (text.includes("SELECT u.id, u.email, u.password_hash")) {
          return { rows: [{ id: 'user-123', email: 'test@example.com', password_hash: await hash('different-password', saltRounds), first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: false, is_verified: true, email_verified: true }] };
        }
        return { rows: [] };
      });

      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'test@example.com',
          password: 'WrongPassword123',
        })
        .expect(401);

      mockDatabaseService.query = originalQuery;
    });
  });

  describe('Given POST /api/v1/auth/logout, When authenticated, Then', () => {
    it('should return 204 and clear cookie', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Cookie', ['taskd_session=valid-session-token'])
        .expect(204);

      expect(response.headers['set-cookie']).toBeDefined();
    });
  });

  describe('Given POST /api/v1/auth/forgot-password, When requesting reset, Then', () => {
    it('should return success message (anti-enumeration)', async () => {
      const originalQuery = mockDatabaseService.query;
      mockDatabaseService.query = vi.fn(async (text: string) => {
        if (text.includes("SELECT id FROM identity.users WHERE email = $1 AND is_active = TRUE")) {
          return { rows: [] }; // Non-existent email
        }
        return { rows: [] };
      });

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'nonexistent@example.com' })
        .expect(200);

      expect(response.body.message).toContain('If an account exists');
      mockDatabaseService.query = originalQuery;
    });
  });

  describe('Given POST /api/v1/auth/verify-email, When verifying, Then', () => {
    it('should return 200 for valid token', async () => {
      const originalQuery = mockDatabaseService.query;
      mockDatabaseService.query = vi.fn(async (text: string) => {
        if (text.includes('email_verifications')) {
          const tokenHash = await hash('verify-token-123', saltRounds);
          return { rows: [{ id: 'verify-1', user_id: 'user-123', token_hash: tokenHash, expires_at: new Date(Date.now() + 86400000), used_at: null }] };
        }
        return { rows: [] };
      });

      mockDatabaseService.transaction = vi.fn(async (callback: any) => {
        const mockClient = {
          query: vi.fn(async () => undefined),
        };
        return callback(mockClient);
      });

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/verify-email')
        .send({ token: 'verify-token-123' })
        .expect(200);

      expect(response.body.message).toContain('Email has been verified');
      mockDatabaseService.query = originalQuery;
    });
  });
});
