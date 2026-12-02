import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { TwoFactorService } from './two-factor.service.js';
import {
  Enable2FASchema,
  Disable2FASchema,
  Verify2FASchema,
} from './dto/two-factor.dto.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import type { Enable2FADto, Disable2FADto, Verify2FADto } from './dto/two-factor.dto.js';

@Controller('api/v1/2fa')
export class TwoFactorController {
  constructor(private readonly twoFactorService: TwoFactorService) {}

  @Get('initialize')
  @Auth()
  async initialize(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.twoFactorService.initialize2FA(userId);
  }

  @Get('status')
  @Auth()
  async getStatus(@Req() req: Request) {
    const userId = (req as any).user.id;
    const enabled = await this.twoFactorService.is2FAEnabled(userId);
    return { enabled };
  }

  @Post('enable')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async enable(
    @Req() req: Request,
    @Body(new ZodValidationPipe(Enable2FASchema)) dto: Enable2FADto,
  ) {
    const userId = (req as any).user.id;
    return this.twoFactorService.enable2FA(userId, dto);
  }

  @Post('disable')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async disable(
    @Req() req: Request,
    @Body(new ZodValidationPipe(Disable2FASchema)) dto: Disable2FADto,
  ) {
    const userId = (req as any).user.id;
    return this.twoFactorService.disable2FA(userId, dto);
  }

  @Post('verify')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async verify(
    @Req() req: Request,
    @Body(new ZodValidationPipe(Verify2FASchema)) dto: Verify2FADto,
  ) {
    const userId = (req as any).user.id;
    return this.twoFactorService.verify2FACode(userId, dto);
  }

  @Post('verify-backup')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async verifyBackupCode(
    @Req() req: Request,
    @Body('code') code: string,
  ) {
    const userId = (req as any).user.id;
    if (!code) {
      throw new BadRequestException('Code is required');
    }
    const valid = await this.twoFactorService.verifyBackupCode(userId, code);
    if (!valid) {
      throw new BadRequestException('Invalid backup code');
    }
    return { message: 'Backup code verified successfully' };
  }
}
