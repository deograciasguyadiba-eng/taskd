import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { IdentityVerificationService } from './identity-verification.service.js';
import {
  RequestVerificationSchema,
  VerifyPhoneSchema,
  DecisionSchema,
} from './dto/identity-verification.dto.js';
import { Auth, Roles } from '../../common/decorators/auth.decorator.js';
import type {
  RequestVerificationDto,
  VerifyPhoneDto,
  DecisionDto,
} from './dto/identity-verification.dto.js';

@Controller('api/v1/identity-verification')
export class IdentityVerificationController {
  constructor(private readonly identityVerificationService: IdentityVerificationService) {}

  @Post()
  @Auth()
  @HttpCode(HttpStatus.CREATED)
  async requestVerification(
    @Req() req: Request,
    @Body(new ZodValidationPipe(RequestVerificationSchema)) dto: RequestVerificationDto,
  ) {
    const userId = (req as any).user.id;
    return this.identityVerificationService.requestVerification(userId, dto);
  }

  @Get('status')
  @Auth()
  async getVerificationStatus(@Req() req: Request) {
    const userId = (req as any).user.id;
    return this.identityVerificationService.getVerificationStatus(userId);
  }

  @Post('verify-phone')
  @Auth()
  @HttpCode(HttpStatus.OK)
  async verifyPhone(
    @Req() req: Request,
    @Body(new ZodValidationPipe(VerifyPhoneSchema)) dto: VerifyPhoneDto,
  ) {
    const userId = (req as any).user.id;
    return this.identityVerificationService.verifyPhone(userId, dto);
  }

  @Get('pending')
  @Roles('ADMIN')
  async getPendingVerifications(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    return this.identityVerificationService.getPendingVerifications(parseInt(page, 10), parseInt(limit, 10));
  }

  @Get()
  @Roles('ADMIN')
  async getAllVerifications(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('status') status?: string,
  ) {
    return this.identityVerificationService.getAllVerifications(parseInt(page, 10), parseInt(limit, 10), status);
  }

  @Patch(':id/decision')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async decideVerification(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(DecisionSchema)) dto: DecisionDto,
    @Req() req: Request,
  ) {
    const adminId = (req as any).user.id;
    return this.identityVerificationService.decideVerification(id, dto, adminId);
  }
}
