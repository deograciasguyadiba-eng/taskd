import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { ConfigService } from '../config/config.service.js';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { createCipheriv, createDecipheriv, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { generateSecret, verify, generateURI } from 'otplib';

const scryptAsync = promisify(scrypt);

function encrypt(text: string, key: string): string {
  const iv = randomBytes(16);
  const keyBuffer = Buffer.from(key, 'utf8');
  const cipher = createCipheriv('aes-256-gcm', keyBuffer, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decrypt(encryptedData: string, key: string): string {
  const buffer = Buffer.from(encryptedData, 'base64');
  const iv = buffer.subarray(0, 16);
  const tag = buffer.subarray(16, 32);
  const encrypted = buffer.subarray(32);
  const keyBuffer = Buffer.from(key, 'utf8');
  const decipher = createDecipheriv('aes-256-gcm', keyBuffer, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

function generateBackupCodes(): string[] {
  const codes: string[] = [];
  for (let i = 0; i < 8; i++) {
    codes.push(randomBytes(4).toString('hex').toUpperCase());
  }
  return codes;
}

@Injectable()
export class TwoFactorService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
  ) {}

  async getEncryptionKey(): Promise<string> {
    const key = this.configService.getTotpEncryptionKey();
    if (!key || key.length < 32) {
      throw new Error('TOTP_ENCRYPTION_KEY must be at least 32 characters');
    }
    return key;
  }

  async enable2FA(userId: string, dto: { password: string; code: string }) {
    // Verify password
    const userResult = await this.databaseService.query(
      `SELECT id, password_hash FROM identity.users WHERE id = $1`,
      [userId],
    );

    if (userResult.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    const user = userResult.rows[0];
    const isValid = await bcrypt.compare(dto.password, user.password_hash);
    if (!isValid) {
      throw new BadRequestException('Invalid password');
    }

    // Check 2FA not already enabled
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.two_factor_secrets WHERE user_id = $1 AND is_enabled = TRUE`,
      [userId],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('2FA is already enabled');
    }

    // Verify TOTP code
    const secretResult = await this.databaseService.query(
      `SELECT encrypted_secret FROM identity.two_factor_secrets WHERE user_id = $1`,
      [userId],
    );

    if (secretResult.rows.length === 0) {
      throw new BadRequestException('No 2FA secret found. Please initialize 2FA first.');
    }

    const key = await this.getEncryptionKey();
    const secret = decrypt(secretResult.rows[0].encrypted_secret, key);

    const isValidToken = verify({ token: dto.code, secret });
    if (!isValidToken) {
      throw new BadRequestException('Invalid verification code');
    }

    // Enable 2FA
    await this.databaseService.query(
      `UPDATE identity.two_factor_secrets SET is_enabled = TRUE, updated_at = NOW() WHERE user_id = $1`,
      [userId],
    );

    // Generate backup codes
    const backupCodes = generateBackupCodes();
    const hashedBackupCodes = await Promise.all(backupCodes.map(code => bcrypt.hash(code, 12)));
    await this.databaseService.query(
      `UPDATE identity.two_factor_secrets SET backup_codes = $1 WHERE user_id = $2`,
      [JSON.stringify(hashedBackupCodes), userId],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, '2FA_ENABLED', 'user', userId, null],
    );

    return { message: '2FA enabled successfully', backupCodes };
  }

  async initialize2FA(userId: string) {
    // Check if secret already exists
    const existing = await this.databaseService.query(
      `SELECT id FROM identity.two_factor_secrets WHERE user_id = $1`,
      [userId],
    );

    if (existing.rows.length > 0) {
      throw new ConflictException('2FA secret already exists');
    }

    // Generate secret
    const secret = generateSecret();
    const key = await this.getEncryptionKey();
    const encryptedSecret = encrypt(secret, key);

    // Generate backup codes
    const backupCodes = generateBackupCodes();
    const hashedBackupCodes = await Promise.all(backupCodes.map(code => bcrypt.hash(code, 12)));

    await this.databaseService.query(
      `INSERT INTO identity.two_factor_secrets (user_id, encrypted_secret, backup_codes, is_enabled, created_at, updated_at)
       VALUES ($1, $2, $3, FALSE, NOW(), NOW())`,
      [userId, encryptedSecret, JSON.stringify(hashedBackupCodes)],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, '2FA_INITIALIZED', 'user', userId, null],
    );

    const otpauthUrl = generateURI({ label: userId, issuer: 'TaskD', secret });

    return { secret, otpauthUrl, backupCodes };
  }

  async disable2FA(userId: string, dto: { password: string; code: string }) {
    // Verify password
    const userResult = await this.databaseService.query(
      `SELECT id, password_hash FROM identity.users WHERE id = $1`,
      [userId],
    );

    if (userResult.rows.length === 0) {
      throw new NotFoundException('User not found');
    }

    const user = userResult.rows[0];
    const isValid = await bcrypt.compare(dto.password, user.password_hash);
    if (!isValid) {
      throw new BadRequestException('Invalid password');
    }

    // Verify 2FA is enabled
    const secretResult = await this.databaseService.query(
      `SELECT encrypted_secret FROM identity.two_factor_secrets WHERE user_id = $1 AND is_enabled = TRUE`,
      [userId],
    );

    if (secretResult.rows.length === 0) {
      throw new ConflictException('2FA is not enabled');
    }

    // Verify TOTP code
    const key = await this.getEncryptionKey();
    const secret = decrypt(secretResult.rows[0].encrypted_secret, key);

    const isValidToken = verify({ token: dto.code, secret });
    if (!isValidToken) {
      throw new BadRequestException('Invalid verification code');
    }

    // Disable 2FA
    await this.databaseService.query(
      `UPDATE identity.two_factor_secrets SET is_enabled = FALSE, updated_at = NOW() WHERE user_id = $1`,
      [userId],
    );

    // Create audit log
    await this.databaseService.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [userId, '2FA_DISABLED', 'user', userId, null],
    );

    return { message: '2FA disabled successfully' };
  }

  async verify2FACode(userId: string, dto: { code: string }) {
    const secretResult = await this.databaseService.query(
      `SELECT encrypted_secret, is_enabled FROM identity.two_factor_secrets WHERE user_id = $1`,
      [userId],
    );

    if (secretResult.rows.length === 0 || !secretResult.rows[0].is_enabled) {
      throw new ConflictException('2FA is not enabled for this user');
    }

    const key = await this.getEncryptionKey();
    const secret = decrypt(secretResult.rows[0].encrypted_secret, key);

    const isValidToken = verify({ token: dto.code, secret });
    if (!isValidToken) {
      throw new BadRequestException('Invalid verification code');
    }

    return { message: '2FA code verified successfully' };
  }

  async is2FAEnabled(userId: string): Promise<boolean> {
    const result = await this.databaseService.query(
      `SELECT is_enabled FROM identity.two_factor_secrets WHERE user_id = $1`,
      [userId],
    );
    return result.rows.length > 0 && result.rows[0].is_enabled;
  }

  async verifyBackupCode(userId: string, code: string): Promise<boolean> {
    const result = await this.databaseService.query(
      `SELECT backup_codes FROM identity.two_factor_secrets WHERE user_id = $1 AND is_enabled = TRUE`,
      [userId],
    );

    if (result.rows.length === 0) {
      return false;
    }

    const backupCodes: string[] = JSON.parse(result.rows[0].backup_codes);
    const codeHash = await bcrypt.hash(code, 12);

    const codeIndex = backupCodes.findIndex(hashedCode => {
      // Compare by re-hashing (we stored bcrypt hashes)
      return false; // We need to compare differently
    });

    // Actually, we stored bcrypt hashes, so we need to compare each
    for (const hashedCode of backupCodes) {
      const isValid = await bcrypt.compare(code, hashedCode);
      if (isValid) {
        // Remove used backup code
        const updatedCodes = backupCodes.filter(c => c !== hashedCode);
        await this.databaseService.query(
          `UPDATE identity.two_factor_secrets SET backup_codes = $1 WHERE user_id = $2`,
          [JSON.stringify(updatedCodes), userId],
        );
        return true;
      }
    }

    return false;
  }
}
