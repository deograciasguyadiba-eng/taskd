import {
  Body,
  Controller,
  Post,
  Req,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { AuthService } from './auth.service.js';
import type {
  RegisterDto,
  LoginDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyEmailDto,
  ChangePasswordDto,
} from './dto/auth.dto.js';
import {
  RegisterSchema,
  LoginSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  VerifyEmailSchema,
  ChangePasswordSchema,
} from './dto/auth.dto.js';
import { Public, Auth, Skip2FA } from '../../common/decorators/auth.decorator.js';

@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Public()
  async register(
    @Body(new ZodValidationPipe(RegisterSchema)) dto: RegisterDto,
  ) {
    const result = await this.authService.register(dto);
    return {
      data: {
        user: {
          id: result.id,
          email: result.email,
          firstName: result.firstName,
          lastName: result.lastName,
        },
        emailVerificationToken: result.emailVerificationToken,
      },
      error: null,
      meta: {
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginSchema)) dto: LoginDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ipAddress = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    const result = await this.authService.login(dto, ipAddress);

    if (result.requires2FA) {
      return res.status(HttpStatus.OK).json({
        data: {
          user: result.user,
          requires2FA: true,
          sessionId: result.sessionId,
          expiresAt: result.expiresAt,
        },
        error: null,
        meta: {
          timestamp: new Date().toISOString(),
        },
      });
    }

    res.cookie('taskd_session', result.sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: result.expiresAt ? new Date(result.expiresAt).getTime() - Date.now() : undefined,
      path: '/',
    });

    return res.status(HttpStatus.OK).json({
      data: {
        user: result.user,
      },
      error: null,
      meta: {
        timestamp: new Date().toISOString(),
      },
    });
  }

  @Post('verify-2fa')
  @Public()
  @HttpCode(HttpStatus.OK)
  async verify2faLogin(
    @Body('sessionId') sessionId: string,
    @Body('code') code: string,
    @Res() res: Response,
  ) {
    if (!sessionId || !code) {
      throw new BadRequestException('Session ID and code are required');
    }

    const result = await this.authService.verify2faLogin(sessionId, { code });

    res.cookie('taskd_session', result.sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: result.expiresAt ? new Date(result.expiresAt).getTime() - Date.now() : undefined,
      path: '/',
    });

    return res.status(HttpStatus.OK).json({
      data: {
        requires2FA: false,
      },
      error: null,
      meta: {
        timestamp: new Date().toISOString(),
      },
    });
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res() res: Response) {
    const sessionToken = req.cookies?.['taskd_session'];
    if (sessionToken) {
      await this.authService.revokeSession(sessionToken);
    }

    res.clearCookie('taskd_session', { path: '/', httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' });
    return res.status(HttpStatus.NO_CONTENT).send();
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body(new ZodValidationPipe(ForgotPasswordSchema)) dto: ForgotPasswordDto,
  ) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @Public()
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body(new ZodValidationPipe(ResetPasswordSchema)) dto: ResetPasswordDto,
  ) {
    return this.authService.resetPassword(dto);
  }

  @Post('verify-email')
  @Public()
  @HttpCode(HttpStatus.OK)
  async verifyEmail(
    @Body(new ZodValidationPipe(VerifyEmailSchema)) dto: VerifyEmailDto,
  ) {
    return this.authService.verifyEmail(dto);
  }

  @Post('change-password')
  @Auth()
  @Skip2FA()
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Body(new ZodValidationPipe(ChangePasswordSchema)) dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.id;
    return this.authService.changePassword(userId, dto);
  }
}
