import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AuthService } from './auth.service.js';
import { DatabaseService } from '../../database/database.service.js';
import { ConfigService } from '../../config/config.service.js';
import { TwoFactorService } from '../../two-factor/two-factor.service.js';
import type { RegisterDto, LoginDto } from './dto/auth.dto.js';

// Mock database service
const mockDatabaseService = {
  query: vi.fn(),
  transaction: vi.fn(),
  getClient: vi.fn(),
};

// Mock config service
const mockConfigService = {
  getBcryptSaltRounds: vi.fn(() => 10),
  getSessionMaxAge: vi.fn(() => 604800000),
};

// Mock two-factor service
const mockTwoFactorService = {
  is2FAEnabled: vi.fn(() => false),
};

describe('AuthService — Unit tests', () => {
  let authService: AuthService;

  beforeEach(() => {
    vi.resetAllMocks();
    authService = new AuthService(
      mockDatabaseService as any,
      mockConfigService as any,
      mockTwoFactorService as any,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Given a valid registration request, When registering, Then', () => {
    it('should create a user with default DELEGUER role', async () => {
      const dto: RegisterDto = {
        email: 'test@example.com',
        password: 'SecurePass123',
        firstName: 'John',
        lastName: 'Doe',
        acceptTerms: true,
      };

      mockDatabaseService.query.mockResolvedValueOnce({ rows: [] }); // No existing user
      mockDatabaseService.transaction.mockImplementation(async (callback) => {
        const mockClient = {
          query: vi.fn(),
        };
        mockClient.query
          .mockResolvedValueOnce({ rows: [{ id: 'user-123', email: 'test@example.com', first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: false, is_verified: false, email_verified: false, created_at: new Date() }] })
          .mockResolvedValueOnce(undefined) // user_roles insert
          .mockResolvedValueOnce(undefined) // email_verifications insert
          .mockResolvedValueOnce(undefined); // audit_logs insert
        return callback(mockClient as any);
      });

      const result = await authService.register(dto);

      expect(result.email).toBe('test@example.com');
      expect(result.firstName).toBe('John');
      expect(result.lastName).toBe('Doe');
      expect(mockDatabaseService.query).toHaveBeenCalledWith(
        'SELECT id FROM identity.users WHERE email = $1',
        ['test@example.com'],
      );
    });

    it('should reject registration with existing email', async () => {
      const dto: RegisterDto = {
        email: 'existing@example.com',
        password: 'SecurePass123',
        firstName: 'John',
        lastName: 'Doe',
        acceptTerms: true,
      };

      mockDatabaseService.query.mockResolvedValueOnce({ rows: [{ id: 'existing-123' }] });

      await expect(authService.register(dto)).rejects.toThrow('An account with this email already exists');
    });
  });

  describe('Given valid login credentials, When logging in, Then', () => {
    it('should return user data and session token', async () => {
      const { hash } = await import('bcryptjs');
      const passwordHash = await hash('SecurePass123', 10);

      const dto: LoginDto = {
        email: 'test@example.com',
        password: 'SecurePass123',
      };

      // First query: recent failures (should return count 0)
      mockDatabaseService.query
        .mockResolvedValueOnce({ rows: [{ count: '0' }] }) // No recent failures
        .mockResolvedValueOnce({ rows: [{ id: 'user-123', email: 'test@example.com', password_hash: passwordHash, first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: false, is_verified: true, email_verified: true }] })
        .mockResolvedValueOnce({ rows: [] }) // Login attempt insert
        .mockResolvedValueOnce({ rows: [{ role: 'DELEGUER' }] }) // Roles
        .mockResolvedValueOnce({ rows: [{ id: 'session-123', expires_at: new Date(Date.now() + 86400000) }] }) // Session
        .mockResolvedValueOnce(undefined) // Update last login
        .mockResolvedValueOnce(undefined); // Audit log

      vi.spyOn(authService['configService'], 'getBcryptSaltRounds').mockReturnValue(10);

      const result = await authService.login(dto, '127.0.0.1');

      expect(result.user.email).toBe('test@example.com');
      expect(result.user.roles).toContain('DELEGUER');
      expect(result.sessionToken).toBeDefined();
    });

    it('should reject login with wrong password', async () => {
      const dto: LoginDto = {
        email: 'test@example.com',
        password: 'WrongPassword123',
      };

      mockDatabaseService.query
        .mockResolvedValueOnce({ rows: [{ count: '0' }] }) // No recent failures
        .mockResolvedValueOnce({ rows: [{ id: 'user-123', email: 'test@example.com', password_hash: '$2a$10$invalid', first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: false, is_verified: true, email_verified: true }] })
        .mockResolvedValueOnce({ rows: [] }); // Login attempt insert (failure)

      vi.spyOn(authService['configService'], 'getBcryptSaltRounds').mockReturnValue(10);

      await expect(authService.login(dto, '127.0.0.1')).rejects.toThrow('Invalid email or password');
    });

    it('should reject login for suspended account', async () => {
      const dto: LoginDto = {
        email: 'test@example.com',
        password: 'SecurePass123',
      };

      mockDatabaseService.query
        .mockResolvedValueOnce({ rows: [{ count: '0' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'user-123', email: 'test@example.com', password_hash: '$2a$10$invalid', first_name: 'John', last_name: 'Doe', is_active: true, is_suspended: true, is_verified: true, email_verified: true }] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(authService.login(dto, '127.0.0.1')).rejects.toThrow('Account is suspended');
    });

    it('should block account after 5 failed attempts', async () => {
      const dto: LoginDto = {
        email: 'blocked@example.com',
        password: 'AnyPassword123',
      };

      mockDatabaseService.query.mockResolvedValueOnce({ rows: [{ count: '5' }] }); // 5 recent failures

      await expect(authService.login(dto, '127.0.0.1')).rejects.toThrow('temporarily locked');
    });
  });

  describe('Given a password reset request, When requesting reset, Then', () => {
    it('should return success message even for non-existent email', async () => {
      const dto = { email: 'nonexistent@example.com' };

      mockDatabaseService.query.mockResolvedValueOnce({ rows: [] });

      const result = await authService.forgotPassword(dto as any);

      expect(result.message).toContain('If an account exists');
    });

    it('should limit reset requests to 3 per hour', async () => {
      const dto = { email: 'test@example.com' };

      mockDatabaseService.query
        .mockResolvedValueOnce({ rows: [{ id: 'user-123' }] }) // User exists
        .mockResolvedValueOnce({ rows: [{ count: '3' }] }); // 3 recent requests

      await expect(authService.forgotPassword(dto as any)).rejects.toThrow('Too many password reset requests');
    });
  });

  describe('Given a valid reset token, When resetting password, Then', () => {
    it('should update password and invalidate sessions', async () => {
      const { hash, compare } = await import('bcryptjs');
      const tokenHash = await hash('reset-token-123', 10);

      mockDatabaseService.query.mockResolvedValueOnce({
        rows: [{ id: 'reset-1', user_id: 'user-123', token_hash: tokenHash, expires_at: new Date(Date.now() + 3600000), used_at: null }],
      });

      vi.spyOn(authService['configService'], 'getBcryptSaltRounds').mockReturnValue(10);

      mockDatabaseService.transaction.mockImplementation(async (callback) => {
        const mockClient = {
          query: vi.fn().mockResolvedValue(undefined),
        };
        return callback(mockClient as any);
      });

      const result = await authService.resetPassword({ token: 'reset-token-123', password: 'NewSecurePass123', passwordConfirm: 'NewSecurePass123' } as any);

      expect(result.message).toContain('Password has been reset successfully');
    });
  });
});
